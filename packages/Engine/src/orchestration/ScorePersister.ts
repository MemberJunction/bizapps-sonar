import { EntityInfo, LogError, LogStatus, Metadata, RunView, RunViewParams, UserInfo } from "@memberjunction/core";
import {
    FunctionRecordProcessor,
    GenericProcessRunTracker,
    RecordSetProcessor,
} from "@memberjunction/record-set-processor";
import { ArraySource } from "@memberjunction/record-set-processor-base";
import type { RecordRef, RecordResult, RecordSetProcessOptions } from "@memberjunction/record-set-processor-base";
import {
    mjBizAppsSonarScoreBandEntity,
    mjBizAppsSonarScoreModelEntity,
    mjBizAppsSonarScoreEntity,
    mjBizAppsSonarScoreFactorContributionEntity,
    mjBizAppsSonarScoreHistoryEntity,
    mjBizAppsSonarScoreBandTransitionEntity,
    SonarEngineBase,
} from "@mj-biz-apps/sonar-entities";
import {
    BandClassificationInput,
    notifyScoreBandTransition,
} from "../notifications/SonarNotificationService";
import { ScoreResult } from "../scoring/ScoringEngine";
import { encodeContributionDetail } from "../scoring/contributionDetail";
import { planContributions, percentOfTotal } from "../scoring/contributionPlan";
import { selectDepartedAnchors } from "./populationExit";
import {
    TrendBaseline,
    computeDelta,
    dataCompleteness,
    detectBandTransition,
    latestBaselinePerAnchor,
    trendDirection,
} from "../scoring/scoreTrend";
import type { AnchorKey } from "../factors/anchorKey";

/** Progress sink for a persist pass: called with (members persisted so far, total to persist).
 *  Fired once per RSP batch, so its granularity is {@link ScorePersister} batch size. Optional. */
export type ScoreWriteProgress = (processed: number, total: number) => void;

/**
 * Escape a value interpolated into a RunView ExtraFilter (same escape as the one in
 * RunViewFactorEvaluator). These are entity ids read off loaded rows, not user input, but they are
 * still interpolated into a filter string — so they are escaped rather than trusted.
 */
function escapeSqlString(value: string): string {
    return value.split("'").join("''");
}

/**
 * Persists a computed run through **Record Set Processing** — MJ's substrate for looping work —
 * using `BaseEntity.Save()` per record.
 *
 * ## Why this replaced the set-based writer
 *
 * The previous `ScoreWriter` flushed a whole run in a handful of raw `INSERT`/`MERGE` statements via
 * `provider.ExecuteSQL`. That was fast, and it silently skipped everything the save pipeline does:
 * field validation, Entity Actions (including `Validate`, a real blocking gate), Record Changes, and
 * cache invalidation. Hand-written DML against MJ entity tables is an anti-pattern for exactly that
 * reason — nothing fails loudly, so the gaps surface months later as missing audit history or a
 * configured workflow that never ran.
 *
 * Going through `Save()` costs round trips. Measured on a 2,000-member model (4 row-writes each):
 * set-based ~2.5s, this path ~78s at `MaxConcurrency` 1 and ~17s at 10. That is the price of a
 * correct write, and for a scheduled recompute it is the right trade — plus we now get a persisted
 * audit trail in `MJ: Process Runs`, progress, resume, pause/cancel, and per-record error isolation,
 * none of which the set-based path had.
 *
 * ## The atomicity change — read this before touching the contribution logic
 *
 * The set-based writer wrapped the entire run in ONE transaction, specifically so that its
 * "DELETE every contribution for the model, then re-insert" could not leave the population stripped
 * of explainability if the run died midway. RSP has **per-record** isolation and no run-spanning
 * transaction, so that delete-then-reinsert shape is no longer safe: a crash between the two would
 * blow away every member's contribution breakdown with nothing to roll back.
 *
 * So contributions are **reconciled in place per member** instead — existing rows updated, missing
 * ones inserted, surplus ones deleted — which means a member's breakdown is never absent, only ever
 * old or new. Run-level all-or-nothing is genuinely gone: a failed run now leaves some members on
 * new scores and some on old. That is a real behavioural change, and it is the reason RSP tracks the
 * run and supports resume. Do not "optimise" this back into a bulk delete.
 */
export class ScorePersister {
    /**
     * Records processed concurrently within a batch. RSP's own default is **1**, which on the
     * benchmark above is ~4.5x slower than 10 for no benefit — so we set it explicitly rather than
     * inherit a default that quietly costs a minute a run.
     */
    public static readonly DefaultConcurrency = 10;

    /** Records per batch. RSP checkpoints between batches, so this is also the resume granularity. */
    private static readonly BatchSize = 200;

    /**
     * Compute → persist. Signature-compatible with the retired `ScoreWriter.write` so callers
     * (RecomputeOrchestrator) are unaffected.
     *
     * @returns the number of members persisted.
     */
    public async write(
        model: mjBizAppsSonarScoreModelEntity,
        versionId: string,
        scores: Map<string, ScoreResult>,
        asOf: Date,
        contextUser: UserInfo,
        runId?: string,
        anchorKeys?: AnchorKey[],
        onProgress?: ScoreWriteProgress,
    ): Promise<number> {
        if (scores.size === 0) {
            await this.clearModel(model, contextUser);
            onProgress?.(0, 0);
            return 0;
        }

        const context = await this.loadContext(model, versionId, scores, asOf, anchorKeys, contextUser);

        const refs: RecordRef[] = [...scores.keys()].map((anchorRecordId) => ({
            EntityID: model.AnchorEntityID,
            RecordID: anchorRecordId,
            Record: scores.get(anchorRecordId),
        }));

        const options: RecordSetProcessOptions = {
            Source: new ArraySource(refs, model.AnchorEntityID),
            Processor: new FunctionRecordProcessor((record) => this.persistMember(record, context, runId, contextUser)),
            Tracker: new GenericProcessRunTracker(),
            ContextUser: contextUser,
            EntityID: model.AnchorEntityID,
            BatchSize: ScorePersister.BatchSize,
            MaxConcurrency: ScorePersister.DefaultConcurrency,
            Resume: false,
            OnAfterBatch: async (_batch, processed) => {
                onProgress?.(processed, scores.size);
                return null;
            },
        };
        const result = await RecordSetProcessor.Instance.Process(options);

        // RSP never throws on logical failure — a caller that ignores Status silently accepts a
        // half-written population, which is exactly how a benchmark once reported a circuit-breaker
        // abort as a fast run.
        if (result.Status !== "Completed") {
            throw new Error(
                `ScorePersister: run did not complete (Status=${result.Status}, ` +
                    `processed=${result.Processed}, ok=${result.Success}, failed=${result.Error}, ` +
                    `skipped=${result.Skipped}). ` +
                    `ProcessRunID=${result.ProcessRunID ?? "none"} has the per-record detail.` +
                    (result.ErrorMessage ? ` Run error: ${result.ErrorMessage}` : ""),
            );
        }

        // Population exit (re-port of dc7ce074 from the retired set-based writer): anchors with a
        // Score row that this run did not score have left the population — delete their rows or the
        // triage list keeps serving them. ScoreHistory is append-only and keeps the trail.
        const departed = await this.reconcileDepartures(scores, context);
        if (departed > 0) LogStatus(`ScorePersister: removed ${departed} departed member(s) from the scored population`);

        // Dispatch Unified Inbox notifications (and healthy-band recovery ActionCompletedAt stamps)
        // for any band transitions persisted in this completed run. Never fails the recompute run.
        if (context.transitions.length > 0) {
            await this.dispatchTransitionNotifications(context, runId, contextUser);
        }

        LogStatus(`ScorePersister: persisted ${scores.size} members · ProcessRunID=${result.ProcessRunID ?? "none"}`);
        onProgress?.(scores.size, scores.size);
        return scores.size;
    }

    /** Chunk size for RLS-safe two-step `ScoreID IN (...)` contribution loads. */
    private static readonly ContributionChunkSize = 200;

    /** Everything the per-record work needs, loaded once up front via batched `RunViews` + RLS-safe
     *  two-step contribution reads (zero raw SQL subqueries, zero per-record N+1 reads). */
    private async loadContext(
        model: mjBizAppsSonarScoreModelEntity,
        versionId: string,
        _scores: Map<string, ScoreResult>,
        asOf: Date,
        anchorKeys: AnchorKey[] | undefined,
        contextUser: UserInfo,
    ): Promise<PersistContext> {
        const trendDays = model.TrendWindowDays;
        const needsBaselines = trendDays != null && trendDays > 0;
        const escapedModelId = escapeSqlString(model.ID);

        const initialQueries: RunViewParams[] = [
            {
                EntityName: "MJ_BizApps_Sonar: Scores",
                ExtraFilter: `ScoreModelID='${escapedModelId}'`,
                ResultType: "entity_object",
                // MUST be IgnoreMaxRows. RunView's default cap would silently return a subset, every
                // missed anchor would be treated as new, and the insert would collide with the
                // existing row's unique key.
                IgnoreMaxRows: true,
            },
        ];
        if (needsBaselines) {
            const cutoff = this.subtractDays(asOf, trendDays);
            initialQueries.push({
                EntityName: "MJ_BizApps_Sonar: Score Histories",
                ExtraFilter: `ScoreModelID='${escapedModelId}' AND AsOfDate <= '${cutoff.toISOString()}'`,
                OrderBy: "AsOfDate DESC",
                Fields: ["AnchorRecordID", "NormalizedScore", "BandID"],
                ResultType: "simple",
                IgnoreMaxRows: true,
            });
        }

        const initialResults = await new RunView().RunViews(initialQueries, contextUser);
        const existing = this.indexScoresByAnchor(
            initialResults[0]?.Success
                ? ((initialResults[0].Results ?? []) as mjBizAppsSonarScoreEntity[])
                : [],
        );
        const baselines = needsBaselines
            ? latestBaselinePerAnchor(
                  initialResults[1]?.Success
                      ? ((initialResults[1].Results ?? []) as Array<{
                            AnchorRecordID: string;
                            NormalizedScore: number | null;
                            BandID: string | null;
                        }>)
                      : [],
              )
            : null;

        // Step 2 (RLS-safe two-step read): load contributions by chunked ScoreID IN (...) from the
        // first-class Score rows already retrieved above — no raw SQL subquery over the Score table.
        const scoreIds = [...existing.values()].map((s) => s.ID);
        const contributions = await this.loadContributionsForScoreIds(scoreIds, contextUser);

        const keyJsonById = new Map<string, string>();
        for (const k of anchorKeys ?? []) keyJsonById.set(k.id, k.json);

        return {
            model,
            versionId,
            asOf,
            // ONE timestamp for the whole run, matching the set-based writer: every row of a run
            // shares a ComputedAt, so a run is identifiable by it.
            computedAt: new Date(),
            existing,
            contributions,
            baselines,
            keyJsonById,
            transitions: [],
        };
    }

    /** The per-member write: Score upsert → contribution reconcile → history append → transition. */
    private async persistMember(
        record: RecordRef,
        ctx: PersistContext,
        runId: string | undefined,
        contextUser: UserInfo,
    ): Promise<RecordResult> {
        const anchorRecordId = record.RecordID;
        const result = record.Record as ScoreResult;
        const md = new Metadata();

        const prior = ctx.existing.get(anchorRecordId);
        const priorBand = prior?.BandID ?? null;
        const baseline = ctx.baselines
            ? (ctx.baselines.get(anchorRecordId) ?? null)
            : prior && prior.NormalizedScore != null
              ? { score: prior.NormalizedScore, band: prior.BandID ?? null }
              : null;
        const prevScore = baseline?.score ?? null;
        const prevBand = baseline?.band ?? null;
        const delta = computeDelta(result.normalizedScore, prevScore);
        const completeness = dataCompleteness(result.contributions);

        // 1 — Score upsert. Reuse the existing row so its ID (and anything referencing it) survives.
        const score =
            prior ?? (await md.GetEntityObject<mjBizAppsSonarScoreEntity>("MJ_BizApps_Sonar: Scores", contextUser));
        if (!prior) {
            score.NewRecord();
            score.ScoreModelID = ctx.model.ID;
            score.AnchorEntityID = ctx.model.AnchorEntityID;
            score.AnchorRecordID = anchorRecordId;
            score.AnchorRecordKeyJSON = ctx.keyJsonById.get(anchorRecordId) ?? null;
        }
        score.ScoreModelVersionID = ctx.versionId;
        score.RawScore = result.rawScore;
        score.NormalizedScore = result.normalizedScore;
        score.BandID = result.bandId;
        score.PreviousNormalizedScore = prevScore;
        score.PreviousBandID = prevBand;
        score.Delta = delta;
        score.TrendDirection = trendDirection(delta);
        score.DataCompleteness = completeness;
        score.ComputedAt = ctx.computedAt;
        score.AsOfDate = ctx.asOf;
        score.IsStale = false;
        if (!(await score.Save())) {
            return this.failed(`Score (anchor ${anchorRecordId})`, score.LatestResult?.CompleteMessage);
        }

        // 2 — Contributions, reconciled in place. See the atomicity note in the class doc: this is
        // deliberately NOT delete-all-then-reinsert.
        const reconcile = await this.reconcileContributions(score, result, ctx, contextUser);
        if (reconcile) return reconcile;

        // 3 — History append.
        const history = await md.GetEntityObject<mjBizAppsSonarScoreHistoryEntity>(
            "MJ_BizApps_Sonar: Score Histories",
            contextUser,
        );
        history.NewRecord();
        history.ScoreModelID = ctx.model.ID;
        history.ScoreModelVersionID = ctx.versionId;
        history.AnchorEntityID = ctx.model.AnchorEntityID;
        history.AnchorRecordID = anchorRecordId;
        history.NormalizedScore = result.normalizedScore;
        history.BandID = result.bandId;
        history.AsOfDate = ctx.asOf;
        history.ComputedAt = ctx.computedAt;
        history.DataCompleteness = completeness;
        history.ContributionsJSON = JSON.stringify(result.contributions);
        if (!(await history.Save())) {
            return this.failed(`ScoreHistory (anchor ${anchorRecordId})`, history.LatestResult?.CompleteMessage);
        }

        // 4 — Band transition, measured run-over-run against the immediately-prior band (independent
        // of the trend window), so its Direction comes from the run-over-run move.
        const lastRunDelta = prior ? computeDelta(result.normalizedScore, prior.NormalizedScore) : null;
        const transition = detectBandTransition(priorBand, result.bandId, !!prior, lastRunDelta);
        if (transition) {
            const row = await md.GetEntityObject<mjBizAppsSonarScoreBandTransitionEntity>(
                "MJ_BizApps_Sonar: Score Band Transitions",
                contextUser,
            );
            row.NewRecord();
            row.ScoreModelID = ctx.model.ID;
            row.AnchorRecordID = anchorRecordId;
            row.FromBandID = transition.fromBandId;
            row.ToBandID = transition.toBandId;
            row.Direction = transition.direction;
            row.OccurredAt = ctx.computedAt;
            row.RecomputeRunID = runId ?? null;
            row.Handled = false;
            if (!(await row.Save())) {
                return this.failed(`ScoreBandTransition (anchor ${anchorRecordId})`, row.LatestResult?.CompleteMessage);
            }
            ctx.transitions.push({
                transitionId: row.ID ?? null,
                anchorRecordId,
                fromBandId: transition.fromBandId,
                toBandId: transition.toBandId,
                direction: transition.direction,
                normalizedScore: result.normalizedScore,
            });
        }

        return { Status: "Succeeded" };
    }

    /**
     * Bring this score's contribution rows in line with the computed set: update the ones that
     * exist, insert what's missing, delete what's surplus. Returns a failure result, or `undefined`
     * when everything saved.
     */
    private async reconcileContributions(
        score: mjBizAppsSonarScoreEntity,
        result: ScoreResult,
        ctx: PersistContext,
        contextUser: UserInfo,
    ): Promise<RecordResult | undefined> {
        const md = new Metadata();
        const existing = ctx.contributions.get(score.ID) ?? [];
        const plan = planContributions(existing.length, result.contributions.length);
        let i = 0;

        for (const c of result.contributions) {
            const row =
                existing[i++] ??
                (await md.GetEntityObject<mjBizAppsSonarScoreFactorContributionEntity>(
                    "MJ_BizApps_Sonar: Score Factor Contributions",
                    contextUser,
                ));
            if (!row.IsSaved) {
                row.NewRecord();
                row.ScoreID = score.ID;
            }
            row.ModelFactorID = c.modelFactorId;
            row.FactorID = c.factorId;
            row.RawValue = c.rawValue;
            row.NormalizedValue = c.normalizedContribution;
            row.WeightedContribution = c.weightedValue;
            // PercentOfTotal is 0/null when the member had no data for the factor — see the trap
            // documented in scoring/factorDrag.ts before reasoning about "why" off this column.
            row.PercentOfTotal = percentOfTotal(c.weightedValue, result.rawScore);
            row.HadData = c.hadData;
            row.MissingDataApplied = c.missingDataApplied;
            row.DetailJSON = encodeContributionDetail(c.explanation);
            if (!(await row.Save())) {
                return this.failed(`Contribution (score ${score.ID})`, row.LatestResult?.CompleteMessage);
            }
        }

        // Surplus rows from a previous version with more factors than the current one.
        for (const stale of existing.slice(existing.length - plan.Delete)) {
            if (!(await stale.Delete())) {
                return this.failed(`Contribution delete (score ${score.ID})`, stale.LatestResult?.CompleteMessage);
            }
        }
        return undefined;
    }

    private failed(what: string, message: string | undefined): RecordResult {
        return { Status: "Failed", ErrorMessage: `${what}: ${message ?? "unknown error"}` };
    }

    /**
     * The partial-exit case: delete the Score (and its contributions) of every anchor that has a
     * row but was not in this run's population. Same FK order as clearModel — contributions first.
     * Uses the context's already-loaded maps, so it costs no extra reads.
     */
    private async reconcileDepartures(scores: Map<string, ScoreResult>, ctx: PersistContext): Promise<number> {
        const departed = selectDepartedAnchors(ctx.existing.keys(), new Set(scores.keys()));
        for (const anchorRecordId of departed) {
            const score = ctx.existing.get(anchorRecordId);
            if (!score) continue;
            for (const row of ctx.contributions.get(score.ID) ?? []) {
                if (!(await row.Delete())) {
                    throw new Error(
                        `ScorePersister: departed-member contribution delete failed (score ${score.ID}): ` +
                            `${row.LatestResult?.CompleteMessage ?? "unknown error"}`,
                    );
                }
            }
            if (!(await score.Delete())) {
                throw new Error(
                    `ScorePersister: departed-member score delete failed (anchor ${anchorRecordId}): ` +
                        `${score.LatestResult?.CompleteMessage ?? "unknown error"}`,
                );
            }
        }
        return departed.length;
    }

    /**
     * The empty-population case: remove this model's Scores and their contributions. Contributions
     * go first — they are the only FK onto Score and it is NO_ACTION, so the reverse order violates
     * it. Per-record, like everything else here.
     */
    private async clearModel(model: mjBizAppsSonarScoreModelEntity, contextUser: UserInfo): Promise<void> {
        const scores = await this.loadExistingScores(model, contextUser);
        if (scores.size === 0) return;
        const contributions = await this.loadContributionsForScoreIds(
            [...scores.values()].map((s) => s.ID),
            contextUser,
        );
        for (const rows of contributions.values()) {
            for (const row of rows) await row.Delete();
        }
        for (const score of scores.values()) await score.Delete();
    }

    private indexScoresByAnchor(
        rows: mjBizAppsSonarScoreEntity[],
    ): Map<string, mjBizAppsSonarScoreEntity> {
        const byAnchor = new Map<string, mjBizAppsSonarScoreEntity>();
        for (const score of rows) {
            byAnchor.set(score.AnchorRecordID, score);
        }
        return byAnchor;
    }

    /** Current Score rows for this model, keyed by AnchorRecordID (for find-or-create). */
    private async loadExistingScores(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<Map<string, mjBizAppsSonarScoreEntity>> {
        const result = await new RunView().RunView<mjBizAppsSonarScoreEntity>(
            {
                EntityName: "MJ_BizApps_Sonar: Scores",
                ExtraFilter: `ScoreModelID='${escapeSqlString(model.ID)}'`,
                ResultType: "entity_object",
                IgnoreMaxRows: true,
            },
            contextUser,
        );
        return this.indexScoresByAnchor(result.Success ? (result.Results ?? []) : []);
    }

    /**
     * RLS-safe two-step contribution load: takes `ScoreID`s already returned by a first-class
     * `RunView` on `Scores` and batches chunked `ScoreID IN (...)` queries via `RunViews`.
     * Zero raw SQL subqueries.
     */
    private async loadContributionsForScoreIds(
        scoreIds: string[],
        contextUser: UserInfo,
    ): Promise<Map<string, mjBizAppsSonarScoreFactorContributionEntity[]>> {
        const byScore = new Map<string, mjBizAppsSonarScoreFactorContributionEntity[]>();
        if (scoreIds.length === 0) return byScore;

        const queries: RunViewParams[] = [];
        for (let i = 0; i < scoreIds.length; i += ScorePersister.ContributionChunkSize) {
            const chunk = scoreIds
                .slice(i, i + ScorePersister.ContributionChunkSize)
                .map((id) => `'${escapeSqlString(id)}'`)
                .join(",");
            queries.push({
                EntityName: "MJ_BizApps_Sonar: Score Factor Contributions",
                ExtraFilter: `ScoreID IN (${chunk})`,
                ResultType: "entity_object",
                IgnoreMaxRows: true,
            });
        }

        const results = await new RunView().RunViews(queries, contextUser);
        for (const res of results) {
            if (!res?.Success) continue;
            for (const row of (res.Results ?? []) as mjBizAppsSonarScoreFactorContributionEntity[]) {
                const list = byScore.get(row.ScoreID);
                if (list) list.push(row);
                else byScore.set(row.ScoreID, [row]);
            }
        }
        return byScore;
    }

    /** `asOf` minus N days — the trend-window cutoff date. */
    private subtractDays(asOf: Date, days: number): Date {
        return new Date(asOf.getTime() - days * 24 * 60 * 60 * 1000);
    }

    /**
     * Dispatch `Sonar: Score Band Transition` notifications (and healthy-band recovery
     * `ActionCompletedAt` stamps) for every transition persisted during this run. Best-effort:
     * failures are logged and never fail the completed score persistence pass.
     */
    private async dispatchTransitionNotifications(
        ctx: PersistContext,
        runId: string | undefined,
        contextUser: UserInfo,
    ): Promise<void> {
        try {
            const allBands = await this.resolveBandsForNotification(ctx.model, contextUser);
            const bandById = new Map<string, BandClassificationInput>();
            for (const b of allBands) {
                if (b.id) bandById.set(b.id.toLowerCase(), b);
            }

            const md = new Metadata();
            const anchorEntity: EntityInfo | undefined =
                typeof md.EntityByID === "function" ? md.EntityByID(ctx.model.AnchorEntityID) : undefined;
            const { ownersByAnchor, namesByAnchor } = await this.resolveAnchorOwnersAndNames(
                anchorEntity,
                ctx.transitions.map((t) => t.anchorRecordId),
                contextUser,
            );

            for (const t of ctx.transitions) {
                const fromBand = t.fromBandId ? (bandById.get(t.fromBandId.toLowerCase()) ?? { id: t.fromBandId }) : null;
                const toBand = t.toBandId ? (bandById.get(t.toBandId.toLowerCase()) ?? { id: t.toBandId }) : null;
                await notifyScoreBandTransition(
                    {
                        modelId: ctx.model.ID,
                        modelName: ctx.model.Name ?? ctx.model.ID,
                        anchorEntityId: ctx.model.AnchorEntityID,
                        anchorEntityName: anchorEntity?.Name ?? null,
                        anchorRecordId: t.anchorRecordId,
                        anchorDisplayName: namesByAnchor.get(t.anchorRecordId) ?? null,
                        transitionId: t.transitionId,
                        recomputeRunId: runId ?? null,
                        fromBand,
                        toBand,
                        allBands,
                        direction: t.direction,
                        normalizedScore: t.normalizedScore,
                        modelOwnerUserId: ctx.model.OwnerUserID ?? null,
                        accountOwnerUserId: ownersByAnchor.get(t.anchorRecordId) ?? null,
                    },
                    contextUser,
                );
            }
        } catch (err: unknown) {
            LogError(
                `ScorePersister: failed dispatching band transition notifications for model ${ctx.model.ID}: ${err instanceof Error ? err.message : String(err)}`,
            );
        }
    }

    /** Resolve band metadata (Label, Severity, IsTerminal) from SonarEngineBase cache with RunView fallback. */
    private async resolveBandsForNotification(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<BandClassificationInput[]> {
        if (!model.BandSetID) return [];
        const cached = SonarEngineBase.Instance?.GetBandsForBandSet?.(model.BandSetID) ?? [];
        if (cached.length > 0) {
            return cached.map((b) => ({
                id: b.ID,
                label: b.Label,
                severity: b.Severity,
                isTerminal: b.IsTerminal,
            }));
        }
        const res = await new RunView().RunView<mjBizAppsSonarScoreBandEntity>(
            {
                EntityName: "MJ_BizApps_Sonar: Score Bands",
                ExtraFilter: `BandSetID='${escapeSqlString(model.BandSetID)}'`,
                Fields: ["ID", "Label", "Severity", "IsTerminal"],
                ResultType: "simple",
            },
            contextUser,
        );
        if (!res.Success) return [];
        return (res.Results ?? []).map((b) => ({
            id: b.ID,
            label: b.Label,
            severity: b.Severity,
            isTerminal: b.IsTerminal,
        }));
    }

    /**
     * Best-effort single batched lookup for anchor record display names and account/record owner
     * user IDs (only if the anchor entity has a single PK and a user-owner FK to `MJ: Users`).
     */
    private async resolveAnchorOwnersAndNames(
        anchorEntity: EntityInfo | undefined,
        anchorRecordIds: string[],
        contextUser: UserInfo,
    ): Promise<{ ownersByAnchor: Map<string, string>; namesByAnchor: Map<string, string> }> {
        const ownersByAnchor = new Map<string, string>();
        const namesByAnchor = new Map<string, string>();
        if (!anchorEntity || anchorRecordIds.length === 0) {
            return { ownersByAnchor, namesByAnchor };
        }
        const pks = anchorEntity.PrimaryKeys ?? [];
        if (pks.length !== 1) {
            return { ownersByAnchor, namesByAnchor };
        }
        const pkField = pks[0].Name;
        const fields = anchorEntity.Fields ?? [];
        const ownerField = fields.find(
            (f) =>
                f.RelatedEntity === "MJ: Users" &&
                /^(?:OwnerUserID|AccountOwnerUserID|AssignedToUserID|OwnerID)$/i.test(f.Name),
        );
        const nameField = anchorEntity.NameField?.Name ?? null;
        if (!ownerField && !nameField) {
            return { ownersByAnchor, namesByAnchor };
        }

        const uniqueIds = [...new Set(anchorRecordIds)];
        const selectFields = [pkField];
        if (ownerField) selectFields.push(ownerField.Name);
        if (nameField && nameField !== pkField) selectFields.push(nameField);

        const idList = uniqueIds.map((id) => `'${escapeSqlString(id)}'`).join(",");
        const res = await new RunView().RunView<Record<string, unknown>>(
            {
                EntityName: anchorEntity.Name,
                ExtraFilter: `${pkField} IN (${idList})`,
                Fields: selectFields,
                ResultType: "simple",
                IgnoreMaxRows: true,
            },
            contextUser,
        );
        if (!res.Success) {
            return { ownersByAnchor, namesByAnchor };
        }
        for (const row of res.Results ?? []) {
            const id = row[pkField] != null ? String(row[pkField]) : null;
            if (!id) continue;
            if (ownerField && typeof row[ownerField.Name] === "string" && row[ownerField.Name]) {
                ownersByAnchor.set(id, String(row[ownerField.Name]));
            }
            if (nameField && typeof row[nameField] === "string" && row[nameField]) {
                namesByAnchor.set(id, String(row[nameField]));
            }
        }
        return { ownersByAnchor, namesByAnchor };
    }
}

/** One persisted ScoreBandTransition queued for Unified Inbox notification dispatch after RSP completes. */
interface PersistedBandTransition {
    transitionId: string | null;
    anchorRecordId: string;
    fromBandId: string | null;
    toBandId: string | null;
    direction: "Improving" | "Worsening";
    normalizedScore: number;
}

/** Everything loaded once up front, shared by every record in the run. */
interface PersistContext {
    model: mjBizAppsSonarScoreModelEntity;
    versionId: string;
    asOf: Date;
    computedAt: Date;
    existing: Map<string, mjBizAppsSonarScoreEntity>;
    contributions: Map<string, mjBizAppsSonarScoreFactorContributionEntity[]>;
    baselines: Map<string, TrendBaseline> | null;
    keyJsonById: Map<string, string>;
    transitions: PersistedBandTransition[];
}
