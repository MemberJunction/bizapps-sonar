import { EntityInfo, LogError, LogStatus, Metadata, RunView, UserInfo } from "@memberjunction/core";
import {
    compileFilterInline,
    CompositeFilterDescriptor,
    RelatedExistsDescriptor,
    ResolvedRelatedSource,
} from "../factors/filter";
import { resolveRelatedExistsSource } from "../factors/relatedExists";
import { isBusinessEntity } from "../metadata/entityScope";
import {
    mjBizAppsSonarScoreModelEntity,
    mjBizAppsSonarModelFactorEntity,
    mjBizAppsSonarFactorEntity,
    mjBizAppsSonarScoreRecomputeRunEntity,
    SonarEngineBase,
} from "@mj-biz-apps/sonar-entities";
import { FactorEvaluationContext, FactorResult } from "../contracts/IFactorEvaluator";
import { FactorCompiler, FactorReadPath } from "../factors/FactorCompiler";
import { AnchorKey, compositeKeyForRow, toAnchorKey } from "../factors/anchorKey";
import { createActionRunner } from "../factors/actionRunner";
import { ACTION_FACTOR_POPULATION_SOFT_CAP } from "../factors/ActionFactorEvaluator";
import {
    NormalizationEngine,
    resolveNormalizationSpec,
} from "../normalization/NormalizationEngine";
import {
    EffectiveMissingDataPolicy,
    ScoreBandDef,
    ScoreResult,
    ScoringEngine,
    ScoringSpec,
    WeightedFactor,
} from "../scoring/ScoringEngine";
import { ScorePersister, ScoreWriteProgress } from "./ScorePersister";

/** Summary of a persisted recompute run. */
export interface RecomputeRunResult {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    runId: string;
    status: "Succeeded" | "Failed";
    recordsScored: number;
}

/** A draft (unsaved) declarative factor to preview — the factor builder's live config.
 *  Enum fields reuse the Factor entity's own types so they line up on assignment. */
export interface FactorPreviewDraft {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    sourceRelatedEntityID: string;
    aggregation: mjBizAppsSonarFactorEntity["Aggregation"];
    aggregateFieldName?: string;
    filterExpression?: string;
    timeWindowID?: string;
    normalizationMethod: mjBizAppsSonarFactorEntity["NormalizationMethod"];
    /** NormalizationParamsJSON for parameterized methods (Logistic/Banded/Lookup). */
    normalizationParamsJSON?: string;
    higherIsBetter: boolean;
}

/** Result of previewing a draft factor over the live population (no persistence). */
export interface FactorPreviewResult {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    /** Members in the population that had data for this factor. */
    membersWithData: number;
    /** A representative member (the highest raw value), or null if none had data. */
    sampleAnchorId: string | null;
    /** That member's raw aggregate ("matching records"), or null. */
    sampleRawValue: number | null;
    /** That member's normalized contribution (0–1 strength), or null. */
    sampleStrength: number | null;
}

/**
 * The conductor (plan §6.1). Wires the trusted, individually-tested stages together into
 * one run: resolve the population → compile + evaluate each factor → normalize → combine
 * into a score per anchor. This is I/O-heavy glue, not new scoring logic.
 *
 * v1 scope: computes and RETURNS scores (no persistence yet); scores from the model's live
 * config (not a published version snapshot); population is the whole anchor entity (no
 * PopulationFilter yet); WeightedSum models only. Unsupported config fails loud.
 */
export class RecomputeOrchestrator {
    private readonly compiler: FactorCompiler;
    /**
     * @param readPath Which read path declarative factors evaluate through. Defaults to `compiled`
     *                 (one set-based SELECT). `runview` routes eligible factors through RunView so
     *                 entity permissions and Row-Level Security apply; ineligible factors fall back.
     *                 Threaded here rather than read from config so a caller can run both and compare.
     */
    constructor(readPath: FactorReadPath = "compiled") {
        this.compiler = new FactorCompiler(createActionRunner(), readPath);
    }

    private readonly normalizer = new NormalizationEngine();
    private readonly scorer = new ScoringEngine();
    private readonly writer = new ScorePersister();

    /** Compute scores for a model and RETURN them (no persistence). */
    public async computeScores(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        modelId: string,
        asOf: Date,
        contextUser: UserInfo,
    ): Promise<Map<string, ScoreResult>> {
        const model = await this.loadModel(modelId, contextUser);
        this.assertSupported(model);
        // Preview is read-only, so a not-yet-Approved Action-backed factor is allowed to run here —
        // that's the whole point of "Simulate" for a draft factor. The Approved gate still applies on persist.
        return (await this.computeForModel(model, asOf, contextUser, true)).scores;
    }

    /**
     * Preview an UNSAVED draft factor over the live population without persisting anything —
     * powers the factor builder's live sample. Builds a transient Factor, then compiles +
     * evaluates + normalizes it through the exact same path a real recompute uses (so the
     * preview matches the eventual score), and returns a representative member's raw value +
     * normalized strength.
     */
    public async previewFactor(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        modelId: string,
        draft: FactorPreviewDraft,
        asOf: Date,
        contextUser: UserInfo,
    ): Promise<FactorPreviewResult> {
        const empty: FactorPreviewResult = { membersWithData: 0, sampleAnchorId: null, sampleRawValue: null, sampleStrength: null };
        const model = await this.loadModel(modelId, contextUser);
        const anchors = await this.resolvePopulation(model, contextUser);
        if (anchors.length === 0) return empty;

        const factor = await this.buildDraftFactor(model, draft, contextUser);
        const evaluator = await this.compiler.compile(factor, contextUser);
        const results = await evaluator.evaluateBatch(anchors, asOf, { contextUser });
        this.normalizer.normalize(resolveNormalizationSpec(factor), results);
        return this.summarizeFactorPreview(results);
    }

    /** Build a transient (unsaved) Declarative Factor from the draft config for ad-hoc compile. */
    private async buildDraftFactor(
        model: mjBizAppsSonarScoreModelEntity,
        draft: FactorPreviewDraft,
        contextUser: UserInfo,
    ): Promise<mjBizAppsSonarFactorEntity> {
        const md = new Metadata();
        const factor = await md.GetEntityObject<mjBizAppsSonarFactorEntity>(
            "MJ_BizApps_Sonar: Factors",
            contextUser,
        );
        factor.NewRecord();
        factor.Name = "(preview)";
        factor.FactorType = "Declarative";
        factor.AnchorEntityID = model.AnchorEntityID;
        factor.ScoreModelID = model.ID;
        factor.SourceRelatedEntityID = draft.sourceRelatedEntityID;
        factor.Aggregation = draft.aggregation;
        if (draft.aggregateFieldName) factor.AggregateFieldName = draft.aggregateFieldName;
        if (draft.filterExpression) factor.FilterExpression = draft.filterExpression;
        if (draft.timeWindowID) factor.TimeWindowID = draft.timeWindowID;
        factor.NormalizationMethod = draft.normalizationMethod;
        if (draft.normalizationParamsJSON) factor.NormalizationParamsJSON = draft.normalizationParamsJSON;
        factor.OutputMin = 0;
        factor.OutputMax = 1;
        factor.HigherIsBetter = draft.higherIsBetter;
        return factor;
    }

    /** Pick the highest-raw-value member with data as the representative sample. */
    private summarizeFactorPreview(results: Map<string, FactorResult>): FactorPreviewResult {
        let sampleId: string | null = null;
        let sampleRaw: number | null = null;
        let sampleStrength: number | null = null;
        let withData = 0;
        for (const [anchorId, r] of results) {
            if (!r.hadData || r.rawValue === null) continue;
            withData++;
            if (sampleRaw === null || r.rawValue > sampleRaw) {
                sampleId = anchorId;
                sampleRaw = r.rawValue;
                sampleStrength = r.normalizedContribution ?? 0;
            }
        }
        return { membersWithData: withData, sampleAnchorId: sampleId, sampleRawValue: sampleRaw, sampleStrength };
    }

    /**
     * Compute AND persist a full run: records a ScoreRecomputeRun, upserts every Score and
     * its contributions, and marks the run Succeeded/Failed. Requires a published model — a
     * persisted Score must reference the ScoreModelVersion that produced it (schema mandates
     * ScoreModelVersionID), so we stamp the model's current version.
     */
    public async recompute(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        modelId: string,
        asOf: Date,
        contextUser: UserInfo,
        onProgress?: ScoreWriteProgress,
    ): Promise<RecomputeRunResult> {
        const model = await this.loadModel(modelId, contextUser);
        this.assertSupported(model);
        if (!model.CurrentVersionID) {
            throw new Error(
                `RecomputeOrchestrator: model ${modelId} must be published (have a current version) before scores can be persisted.`,
            );
        }

        // Capture the start instant ONCE, in memory, and reuse it for both StartedAt and the
        // duration. Reading it back off the saved run is unsafe — the datetimeoffset round-trips
        // through the DB and reparses tz-shifted, which made DurationMs come out negative.
        const startedAt = new Date();
        const run = await this.startRun(model, startedAt, contextUser);
        try {
            // Persisting run: an Action-backed factor must be Approved (false = enforce the gate).
            const { scores, anchorKeys } = await this.computeForModel(model, asOf, contextUser, false);
            const recordsScored = await this.writer.write(
                model,
                model.CurrentVersionID,
                scores,
                asOf,
                contextUser,
                run.ID,
                anchorKeys,
                onProgress,
            );
            await this.finishRun(run, startedAt, "Succeeded", recordsScored);
            return { runId: run.ID, status: "Succeeded", recordsScored };
        } catch (e: unknown) {
            await this.finishRun(
                run,
                startedAt,
                "Failed",
                0,
                e instanceof Error ? e.message : String(e),
            );
            throw e;
        }
    }

    /** The shared pipeline: population → evaluate + normalize each factor → combine. Returns the
     *  scores AND the resolved AnchorKeys (so the persister can write AnchorRecordKeyJSON). */
    private async computeForModel(
        model: mjBizAppsSonarScoreModelEntity,
        asOf: Date,
        contextUser: UserInfo,
        allowUnapprovedActions: boolean,
    ): Promise<{ scores: Map<string, ScoreResult>; anchorKeys: AnchorKey[] }> {
        const anchorKeys = await this.resolvePopulation(model, contextUser);
        if (anchorKeys.length === 0) {
            return { scores: new Map(), anchorKeys };
        }
        const ctx: FactorEvaluationContext = { contextUser };
        const factors = await this.buildWeightedFactors(
            model,
            anchorKeys,
            asOf,
            ctx,
            contextUser,
            allowUnapprovedActions,
        );
        const scoringSpec = await this.resolveScoringSpec(model, contextUser);
        const scores = this.scorer.score(scoringSpec, factors, anchorKeys.map((a) => a.id));
        return { scores, anchorKeys };
    }

    /** Open a ScoreRecomputeRun in the Running state, stamped with the caller's start instant. */
    private async startRun(
        model: mjBizAppsSonarScoreModelEntity,
        startedAt: Date,
        contextUser: UserInfo,
    ): Promise<mjBizAppsSonarScoreRecomputeRunEntity> {
        const md = new Metadata();
        const run = await md.GetEntityObject<mjBizAppsSonarScoreRecomputeRunEntity>(
            "MJ_BizApps_Sonar: Score Recompute Runs",
            contextUser,
        );
        run.NewRecord();
        run.ScoreModelID = model.ID;
        run.ScoreModelVersionID = model.CurrentVersionID;
        run.TriggerType = "Manual";
        run.Scope = "FullPopulation";
        run.StartedAt = startedAt;
        run.Status = "Running";
        await run.Save();
        return run;
    }

    /** Close out a run with its final status and counts. `startedAt` is the caller's in-memory
     *  start instant — used for DurationMs so we never diff against the DB-reparsed StartedAt
     *  (a datetimeoffset that round-trips tz-shifted, which drove DurationMs negative). */
    private async finishRun(
        run: mjBizAppsSonarScoreRecomputeRunEntity,
        startedAt: Date,
        status: "Succeeded" | "Failed",
        recordsScored: number,
        errorMessage?: string,
    ): Promise<void> {
        const completedAt = new Date();
        run.Status = status;
        // Re-stamp StartedAt from the authoritative in-memory instant. It was written once at INSERT
        // (startRun); left alone, this UPDATE would re-persist the value the entity reloaded from the
        // datetime2 column, which comes back tz-shifted — so StartedAt would drift out of sync with
        // CompletedAt. Writing both from fresh in-memory Dates in this one UPDATE keeps them consistent.
        run.StartedAt = startedAt;
        run.CompletedAt = completedAt;
        run.RecordsScored = recordsScored;
        run.DurationMs = completedAt.getTime() - startedAt.getTime();
        if (errorMessage) {
            run.ErrorsJSON = JSON.stringify({ message: errorMessage });
        }
        if (!(await run.Save())) {
            LogError(
                `RecomputeOrchestrator: failed to finalize run ${run.ID}: ${run.LatestResult?.CompleteMessage ?? "unknown"}`,
            );
        }
    }

    private async loadModel(
        modelId: string,
        contextUser: UserInfo,
    ): Promise<mjBizAppsSonarScoreModelEntity> {
        await SonarEngineBase.Instance.Config(false, contextUser);
        const cached = SonarEngineBase.Instance.GetModelById(modelId);
        if (cached) {
            return cached;
        }
        const md = new Metadata();
        const model = await md.GetEntityObject<mjBizAppsSonarScoreModelEntity>(
            "MJ_BizApps_Sonar: Score Models",
            contextUser,
        );
        if (!(await model.Load(modelId))) {
            throw new Error(`RecomputeOrchestrator: ScoreModel ${modelId} not found.`);
        }
        return model;
    }

    /** v1 only combines via WeightedSum; fail loud on other strategies. */
    private assertSupported(model: mjBizAppsSonarScoreModelEntity): void {
        if (model.CombineStrategy !== "WeightedSum") {
            throw new Error(
                `RecomputeOrchestrator: only the WeightedSum combine strategy is supported yet (got '${model.CombineStrategy}').`,
            );
        }
    }

    /** The population to score (v1: every record of the anchor entity), each as an AnchorKey built
     *  from the anchor's full primary key — so single- AND composite-PK anchors are both supported. */
    private async resolvePopulation(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<AnchorKey[]> {
        const md = new Metadata();
        const anchorEntity = md.EntityByID(model.AnchorEntityID);
        if (!anchorEntity) {
            throw new Error(
                `RecomputeOrchestrator: anchor entity ${model.AnchorEntityID} not found in metadata.`,
            );
        }
        const pkFields = anchorEntity.PrimaryKeys.map((pk) => pk.Name);
        const extraFilter = this.compilePopulationFilter(model, anchorEntity, contextUser);
        const rv = new RunView();
        // Record<string, unknown> (not string): an anchor PK can be int/uuid/string, and CompositeKey
        // preserves each value's type — so the row map must not pre-coerce everything to string.
        const result = await rv.RunView<Record<string, unknown>>(
            {
                EntityName: anchorEntity.Name,
                ResultType: "simple",
                Fields: pkFields,
                ExtraFilter: extraFilter ?? undefined,
                // Score the WHOLE population — RunView otherwise caps at the entity's
                // UserViewMaxRows (1000), which would silently leave most members unscored.
                // (A future scale path batches/paginates; for now we resolve all anchor keys.)
                IgnoreMaxRows: true,
            },
            contextUser,
        );
        // Fail loud: a failed population query must NOT silently score nobody (which would read as
        // "everyone lost their score" on a persisted recompute). Surface it so the run is marked Failed.
        if (!result.Success) {
            throw new Error(
                `RecomputeOrchestrator: population query for '${anchorEntity.Name}' failed: ${result.ErrorMessage ?? "unknown error"}.`,
            );
        }
        return (result.Results ?? []).map((row) =>
            toAnchorKey(compositeKeyForRow(anchorEntity, row)),
        );
    }

    /**
     * How many anchor records this model actually scores — the population filter applied, as a
     * COUNT, without materializing a single key.
     *
     * Exists so the UI can show the true scored scope. The Model Builder header used to run a bare
     * whole-entity count and print it as the scope ("2,000 in population" when the real scope was
     * 66), because the filter compiler lives here, server-side: re-implementing it in the browser
     * would duplicate a security-sensitive compiler and hand the client a SQL-building surface.
     * So the count is answered where the compiler already is.
     *
     * Deliberately `count_only` rather than counting `resolvePopulation()`'s result: that reads every
     * PK in the population (uncapped, `IgnoreMaxRows`) just to take `.length`, which on a large anchor
     * entity is a lot of rows pulled to answer a scalar.
     *
     * `total` is the unfiltered entity count, so a caller can say "66 of 2,000" without a second
     * round trip. When there is no filter, `scoped === total`.
     */
    public async countPopulation(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        modelId: string,
        contextUser: UserInfo,
    ): Promise<{ scoped: number; total: number; filtered: boolean }> {
        const model = await this.loadModel(modelId, contextUser);
        const md = new Metadata();
        const anchorEntity = md.EntityByID(model.AnchorEntityID);
        if (!anchorEntity) {
            throw new Error(
                `RecomputeOrchestrator: anchor entity ${model.AnchorEntityID} not found in metadata.`,
            );
        }
        const extraFilter = this.compilePopulationFilter(model, anchorEntity, contextUser);
        if (extraFilter === null) {
            const total = await this.countAnchors(anchorEntity, null, contextUser);
            return { scoped: total, total, filtered: false };
        }
        // Filtered model: batch both count_only reads into a single RunViews round trip.
        const [totalRes, scopedRes] = await new RunView().RunViews(
            [
                { EntityName: anchorEntity.Name, ResultType: "count_only" },
                { EntityName: anchorEntity.Name, ResultType: "count_only", ExtraFilter: extraFilter },
            ],
            contextUser,
        );
        if (!totalRes?.Success) {
            throw new Error(
                `RecomputeOrchestrator: population count for '${anchorEntity.Name}' failed: ${totalRes?.ErrorMessage ?? "unknown error"}.`,
            );
        }
        if (!scopedRes?.Success) {
            throw new Error(
                `RecomputeOrchestrator: population count for '${anchorEntity.Name}' failed: ${scopedRes?.ErrorMessage ?? "unknown error"}.`,
            );
        }
        return {
            scoped: scopedRes.TotalRowCount ?? 0,
            total: totalRes.TotalRowCount ?? 0,
            filtered: true,
        };
    }

    /** One count_only read over the anchor entity, optionally narrowed. Fails loud for the same
     *  reason resolvePopulation does: a swallowed error would read as "nobody is in scope". */
    private async countAnchors(
        anchorEntity: EntityInfo,
        extraFilter: string | null,
        contextUser: UserInfo,
    ): Promise<number> {
        const result = await new RunView().RunView(
            {
                EntityName: anchorEntity.Name,
                ResultType: "count_only",
                ExtraFilter: extraFilter ?? undefined,
            },
            contextUser,
        );
        if (!result.Success) {
            throw new Error(
                `RecomputeOrchestrator: population count for '${anchorEntity.Name}' failed: ${result.ErrorMessage ?? "unknown error"}.`,
            );
        }
        return result.TotalRowCount ?? 0;
    }

    /** Compile ScoreModel.PopulationFilter (a Kendo filter JSON over the anchor's own fields, plus
     *  optional related-record leaves — see RelatedExistsDescriptor) into
     *  a RunView ExtraFilter. Reuses compileFilter for field validation + structure, then inlines
     *  the parameters as escaped literals because RunView's ExtraFilter has no parameter binding.
     *  Returns null when the model has no population filter (the whole anchor entity is scored). */
    private compilePopulationFilter(
        model: mjBizAppsSonarScoreModelEntity,
        anchorEntity: EntityInfo,
        contextUser: UserInfo,
    ): string | null {
        const raw = model.PopulationFilter;
        if (!raw || raw.trim().length === 0) {
            return null;
        }
        let parsed: CompositeFilterDescriptor;
        try {
            parsed = JSON.parse(raw) as CompositeFilterDescriptor;
        } catch {
            throw new Error(
                `RecomputeOrchestrator: ScoreModel ${model.ID} has an invalid PopulationFilter (not valid JSON).`,
            );
        }
        const validColumns = anchorEntity.Fields.map((f) => f.Name);
        // Related-record leaves ("People that have a Member Profile") resolve against metadata here;
        // the compiler itself stays pure. Each resolved entity passes the same scope + Read gate the
        // factor compiler applies (assertRelatedEntityReadable below) before its table name can reach
        // the filter text.
        const md = new Metadata();
        const relatedResolver = (node: RelatedExistsDescriptor): ResolvedRelatedSource => {
            const related = md.EntityByName(node.relatedEntity);
            if (related) {
                this.assertRelatedEntityReadable(related, contextUser);
            }
            return resolveRelatedExistsSource(anchorEntity, related, node);
        };
        return compileFilterInline(parsed, validColumns, { relatedResolver });
    }

    /**
     * SECURITY GATE for a population filter's related-exists table — the same two checks the factor
     * compiler applies to every table its compiled SQL can touch (FactorCompiler.assertEntityReadable).
     * The related-exists leaf becomes a subquery over the related entity's BASE TABLE inside the
     * RunView ExtraFilter, and RunView enforces entity permissions only on the MAIN (anchor) entity —
     * the subqueried table escapes both entity permissions and Row-Level Security. So before its table
     * name reaches the filter text: (1) it must be a business entity (never `__mj` / Sonar-internal
     * plumbing), and (2) the calling user must hold Read on it, because the database will not check
     * either later.
     */
    private assertRelatedEntityReadable(entity: EntityInfo, contextUser: UserInfo): void {
        if (!isBusinessEntity(entity)) {
            throw new Error(
                `RecomputeOrchestrator: population filter references entity '${entity.Name}', which is ` +
                    `not a business entity — framework/Sonar-internal schemas cannot be read by a population filter.`,
            );
        }
        // GetUserPermisions returns null on an internal error — treat that as denied (fail closed).
        const permissions = entity.GetUserPermisions(contextUser);
        if (!permissions?.CanRead) {
            throw new Error(
                `RecomputeOrchestrator: the calling user does not have Read permission on entity ` +
                    `'${entity.Name}', so this model's population filter cannot be compiled.`,
            );
        }
    }

    /** For each rubric row: compile its factor, evaluate it over the population, normalize the results. */
    private async buildWeightedFactors(
        model: mjBizAppsSonarScoreModelEntity,
        anchors: AnchorKey[],
        asOf: Date,
        ctx: FactorEvaluationContext,
        contextUser: UserInfo,
        allowUnapprovedActions: boolean,
    ): Promise<WeightedFactor[]> {
        const modelFactors = await this.loadRubric(model, contextUser);
        if (modelFactors.length === 0) {
            return [];
        }
        const factorsById = await this.loadFactors(modelFactors, contextUser);

        const weighted: WeightedFactor[] = [];
        for (const mf of modelFactors) {
            const factor = factorsById.get(mf.FactorID);
            if (!factor) {
                throw new Error(
                    `RecomputeOrchestrator: Factor ${mf.FactorID} referenced by the rubric was not found.`,
                );
            }
            // Governance gate: an Action-backed factor runs arbitrary code, so it must be promoted to
            // Approved before it can move REAL (persisted) scores. A read-only preview/Simulate passes
            // allowUnapprovedActions=true so a draft factor can be tried before promotion.
            if (
                factor.FactorType === "ActionBacked" &&
                factor.PromotionState !== "Approved" &&
                !allowUnapprovedActions
            ) {
                throw new Error(
                    `RecomputeOrchestrator: Action-backed factor '${factor.Name}' must be Approved before scoring (PromotionState is '${factor.PromotionState ?? "Draft"}').`,
                );
            }
            // ⚠ Cost ceiling (see ACTION_FACTOR_POPULATION_SOFT_CAP). An action factor fires one Action
            // call per anchor with no cross-run caching/budgeting yet, so make a large fan-out LOUD rather
            // than let an expensive recompute happen silently.
            if (
                factor.FactorType === "ActionBacked" &&
                anchors.length > ACTION_FACTOR_POPULATION_SOFT_CAP
            ) {
                LogStatus(
                    `⚠ Sonar: action-backed factor '${factor.Name}' will make ${anchors.length} Action ` +
                        `calls this recompute (one per anchor; >${ACTION_FACTOR_POPULATION_SOFT_CAP} soft cap). ` +
                        `Result caching / IsExpensive budgeting / rate limiting are not implemented yet — ` +
                        `expect proportional cost + latency.`,
                );
            }
            const evaluator = await this.compiler.compile(factor, contextUser);
            const results = await evaluator.evaluateBatch(anchors, asOf, ctx);
            this.normalizer.normalize(
                resolveNormalizationSpec(factor),
                results,
            );
            weighted.push({
                factorId: factor.ID,
                modelFactorId: mf.ID,
                weight: mf.Weight ?? 0,
                missingDataPolicy: this.resolveMissingDataPolicy(mf),
                outputMin: factor.OutputMin ?? 0,
                outputMax: factor.OutputMax ?? 1,
                results,
            });
        }
        return weighted;
    }

    /** The model's rubric rows (factor bindings + weights), served from SonarEngineBase cache. */
    private async loadRubric(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<mjBizAppsSonarModelFactorEntity[]> {
        await SonarEngineBase.Instance.Config(false, contextUser);
        return SonarEngineBase.Instance.GetModelFactorsForModel(model.ID);
    }

    /** Resolve every Factor referenced by the rubric from SonarEngineBase cache (falling back to a
     *  batched RunView only for any IDs absent from the cache). */
    private async loadFactors(
        modelFactors: mjBizAppsSonarModelFactorEntity[],
        contextUser: UserInfo,
    ): Promise<Map<string, mjBizAppsSonarFactorEntity>> {
        await SonarEngineBase.Instance.Config(false, contextUser);
        const byId = new Map<string, mjBizAppsSonarFactorEntity>();
        const missingIds: string[] = [];
        for (const mf of modelFactors) {
            const cached = SonarEngineBase.Instance.GetFactorById(mf.FactorID);
            if (cached) {
                byId.set(cached.ID, cached);
            } else {
                missingIds.push(mf.FactorID);
            }
        }
        if (missingIds.length > 0) {
            const idList = [...new Set(missingIds)].map((id) => `'${id.replace(/'/g, "''")}'`).join(",");
            const result = await new RunView().RunView<mjBizAppsSonarFactorEntity>(
                {
                    EntityName: "MJ_BizApps_Sonar: Factors",
                    ExtraFilter: `ID IN (${idList})`,
                    ResultType: "entity_object",
                },
                contextUser,
            );
            for (const factor of result.Success ? (result.Results ?? []) : []) {
                byId.set(factor.ID, factor);
            }
        }
        return byId;
    }

    /** Resolve a factor's missing-data policy. The schema default "ModelDefault" resolves to
     *  "Zero": no data on an engagement signal means genuinely zero activity, so it should pull
     *  the score down — and fully-missing members still surface at the floor rather than
     *  vanishing from the run. Per-factor "Exclude"/"NeutralMidpoint" override this. */
    private resolveMissingDataPolicy(
        modelFactor: mjBizAppsSonarModelFactorEntity,
    ): EffectiveMissingDataPolicy {
        const policy = modelFactor.MissingDataPolicy ?? "ModelDefault";
        return policy === "ModelDefault" ? "Zero" : policy;
    }

    /** Resolve the model's score scale + bands into a ScoringSpec. */
    private async resolveScoringSpec(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<ScoringSpec> {
        return {
            scaleMin: model.ScoreScaleMin,
            scaleMax: model.ScoreScaleMax,
            bands: await this.loadBands(model, contextUser),
        };
    }

    /** Load the model's bands from SonarEngineBase cache (empty when it has no band set). */
    private async loadBands(
        model: mjBizAppsSonarScoreModelEntity,
        contextUser: UserInfo,
    ): Promise<ScoreBandDef[]> {
        if (!model.BandSetID) {
            return [];
        }
        await SonarEngineBase.Instance.Config(false, contextUser);
        return SonarEngineBase.Instance.GetBandsForBandSet(model.BandSetID).map((b) => ({
            bandId: b.ID,
            label: b.Label,
            minScore: b.MinScore,
            maxScore: b.MaxScore,
        }));
    }
}
