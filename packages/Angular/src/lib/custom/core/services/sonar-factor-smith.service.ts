import { Injectable } from "@angular/core";
import { EntityInfo, Metadata, RunView, RunViewParams } from "@memberjunction/core";
import { sqlString } from "./sql.util";
import { MJActionEntity } from "@memberjunction/core-entities";
import { ActionEngineBase } from "@memberjunction/actions-base";
import { GraphQLActionClient, GraphQLDataProvider } from "@memberjunction/graphql-dataprovider";
import { SonarEngineBase } from "@mj-biz-apps/sonar-entities";
import { extractActionResult } from "./action-result.util";
import { IsBusinessEntity } from "../entity-scope";

/** ActionSmith — the agent every factor job runs as. */
const ACTIONSMITH_AGENT_ID = "AF804075-E543-46E5-8D8F-2A0B8094628C";
/** The async kickoff action (fires the run detached, returns its AgentRunID). */
const START_JOB_ACTION = "Sonar: Start Factor Job";
/** The async AI-refine action (improves an existing signal in place, returns its AgentRunID). */
const REFINE_ACTION = "Sonar: Refine Factor Action";
/** Sonar action that tests a signal over a sample (ephemeral run, gate-bypassed, per-record results in a
 *  Both Result so they round-trip to the browser). See SonarTestSignalAction. */
const TEST_SIGNAL_ACTION = "Sonar: Test Signal";
/** Stops an in-flight ActionSmith run (true abort if this process owns it, else flips the run row). */
const CANCEL_JOB_ACTION = "Sonar: Cancel Factor Job";
/** Binds an approved signal into a Draft model (ActionBacked Factor + Model Factor). */
const BIND_SIGNAL_ACTION = "Sonar: Bind Signal To Model";
/** How far back a terminal-failed run still counts as "recent" for the failures strip (ms). */
const RECENT_FAILURE_WINDOW_MS = 20 * 60 * 1000;
/** Local labels for in-flight jobs (the run row has no description column). Per-browser; fine for labels. */
const LABELS_KEY = "sonar-factor-job-labels";
/** Per-browser store of signal code versions (history/diff/rollback). v1 storage: when we add a server
 *  versions table this whole seam swaps backends; the component only talks to versions()/recordVersion(). */
const VERSIONS_KEY = "sonar-signal-versions";
/** Cap versions kept per signal so localStorage can't grow unbounded. */
const MAX_VERSIONS = 25;

/** A job ActionSmith is still working on, observed by polling its AIAgentRun. */
export interface InFlightJob {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    agentRunId: string;
    status: string;
    startedAt: string;
    label: string;
    latestStep: string | null;
}

/** One step in a job's timeline — what the agent did, in order, with how it ended. */
export interface JobStep {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    name: string;
    status: string;
    startedAt: string;
}

/** A job that finished badly (Failed/Cancelled) recently — surfaced so a dead run doesn't vanish silently. */
export interface FailedJob {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    agentRunId: string;
    status: string;
    label: string;
    finishedAt: string;
    error: string | null;
}

interface AgentRunRow { ID: string; Status: string; __mj_CreatedAt: string }
interface FailedRunRow { ID: string; Status: string; CompletedAt: string | null; __mj_CreatedAt: string; ErrorMessage: string | null }
interface StepRow { StepName: string }
interface StepTimelineRow { StepName: string; Status: string; __mj_CreatedAt: string }

/** A model the user can test a signal against — its anchor supplies the sample record. `status` drives
 *  which models a signal can be BOUND into (only Draft models are editable). */
export interface TestModel { id: string; name: string; anchorEntityID: string; anchorName: string | null; status: string }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers

/** Outcome of a sample test run (factor contract: numeric Value + Explanation). */
export interface SignalTestResult { value: number | null; explanation: string | null; error?: string | null }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
/** One row of a multi-record sample test — the anchor record it ran on plus its outcome. */
export interface SignalSampleRow extends SignalTestResult { anchorRecordId: string }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers

/** One captured snapshot of a signal's code (history/diff/rollback). */
export interface SignalVersion { savedAt: string; code: string; note: string }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers

/** An anchor record the user can target by name in the record picker. */
export interface AnchorRecordOption { id: string; name: string }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
/** One field of the record being scored — the "underlying data" view for a single-record test. */
export interface AnchorField { name: string; value: string }  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers

/**
 * Signal Studio engine — the ASYNC factor-authoring backend (plans §5/§12). Commissions jobs (fires
 * ActionSmith detached via `Sonar: Start Factor Job`, which returns the AgentRunID immediately), then
 * OBSERVES them by polling `AIAgentRun` — no held connection, jobs batch freely. Review/Library lists
 * come from the factor-action catalog (the catalog merge surfaces authored Runtime actions). Code review
 * + approval go through MJ entities. Replaces the old in-builder synchronous harness.
 */
@Injectable({ providedIn: "root" })
export class SonarFactorSmithService {
    private readonly actionIdCache = new Map<string, string>();

    /** Commission a signal: fire ActionSmith detached and return its AgentRunID to track. The signal is
     *  BOUND to `anchorEntityID` — we hand the agent that anchor's schema (entity + related sources + link
     *  fields) as Context so it authors against the real graph instead of guessing which entity to Load. */
    public async startJob(description: string, anchorEntityID?: string | null): Promise<{ ok: boolean; agentRunId?: string; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = await this.resolveActionId(START_JOB_ACTION);
        if (!id) return { ok: false, error: "The factor-job action isn't available." };
        const params: { Name: string; Value: string; Type: "Input" }[] = [{ Name: "Description", Value: description, Type: "Input" }];
        const context = anchorEntityID ? this.buildAnchorContext(anchorEntityID) : null;
        if (context) params.push({ Name: "Context", Value: context, Type: "Input" });
        const res = await this.actionClient().RunAction(id, params);
        if (!res.Success) return { ok: false, error: res.Message || "Couldn't start the job." };
        const out = extractActionResult<{ agentRunId?: string }>(res) ?? {};
        if (!out.agentRunId) return { ok: false, error: "The job didn't return a run id." };
        this.rememberLabel(out.agentRunId, description);
        return { ok: true, agentRunId: out.agentRunId };
    }

    /** Reprompt ActionSmith to improve an existing signal IN PLACE: it rewrites + self-tests the code,
     *  then the server transplants it back onto this signal (→ Pending). Returns the run id to track. */
    public async refineSignal(actionId: string, feedback: string): Promise<{ ok: boolean; agentRunId?: string; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = await this.resolveActionId(REFINE_ACTION);
        if (!id) return { ok: false, error: "The refine action isn't available." };
        const params = [
            { Name: "TargetActionID", Value: actionId, Type: "Input" as const },
            { Name: "Feedback", Value: feedback, Type: "Input" as const },
        ];
        const res = await this.actionClient().RunAction(id, params);
        if (!res.Success) return { ok: false, error: res.Message || "Couldn't start the refine job." };
        const out = extractActionResult<{ agentRunId?: string }>(res) ?? {};
        if (!out.agentRunId) return { ok: false, error: "The refine job didn't return a run id." };
        this.rememberLabel(out.agentRunId, `Refining: ${feedback}`);
        return { ok: true, agentRunId: out.agentRunId };
    }

    /**
     * Load both in-flight jobs (with each job's latest step) AND recent failures in at most 2
     * batched `RunViews` round trips (eliminating the previous N+1 per-job step loop).
     */
    public async loadJobStatus(): Promise<{ inFlight: InFlightJob[]; failures: FailedJob[] }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const since = new Date(Date.now() - RECENT_FAILURE_WINDOW_MS).toISOString();
        const [inFlightRes, failuresRes] = await new RunView().RunViews([
            {
                EntityName: "MJ: AI Agent Runs",
                ExtraFilter: `AgentID='${ACTIONSMITH_AGENT_ID}' AND Status IN ('Running','AwaitingFeedback')`,
                OrderBy: "__mj_CreatedAt DESC",
                MaxRows: 25,
                Fields: ["ID", "Status", "__mj_CreatedAt"],
                ResultType: "simple",
            },
            {
                EntityName: "MJ: AI Agent Runs",
                ExtraFilter: `AgentID='${ACTIONSMITH_AGENT_ID}' AND Status IN ('Failed','Cancelled') AND __mj_CreatedAt>='${since}'`,
                OrderBy: "__mj_CreatedAt DESC",
                MaxRows: 10,
                Fields: ["ID", "Status", "CompletedAt", "__mj_CreatedAt", "ErrorMessage"],
                ResultType: "simple",
            },
        ]);
        const inFlightRows = inFlightRes?.Success ? ((inFlightRes.Results ?? []) as AgentRunRow[]) : [];
        const failureRows = failuresRes?.Success ? ((failuresRes.Results ?? []) as FailedRunRow[]) : [];
        const latestSteps = await this.batchLatestSteps(inFlightRows.map((r) => r.ID));
        const labels = this.labels();

        const inFlight: InFlightJob[] = inFlightRows.map((r) => ({
            agentRunId: r.ID,
            status: r.Status,
            startedAt: r.__mj_CreatedAt,
            label: labels[r.ID] ?? "Authoring a signal…",
            latestStep: latestSteps.get(r.ID) ?? null,
        }));
        const failures: FailedJob[] = failureRows.map((r) => ({
            agentRunId: r.ID,
            status: r.Status,
            label: labels[r.ID] ?? "A signal job",
            finishedAt: r.CompletedAt ?? r.__mj_CreatedAt,
            error: r.ErrorMessage,
        }));
        return { inFlight, failures };
    }

    /** Jobs ActionSmith is still working on — with their latest step, batched via `RunViews`. */
    public async inFlight(): Promise<InFlightJob[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const res = await new RunView().RunView<AgentRunRow>({
            EntityName: "MJ: AI Agent Runs",
            ExtraFilter: `AgentID='${ACTIONSMITH_AGENT_ID}' AND Status IN ('Running','AwaitingFeedback')`,
            OrderBy: "__mj_CreatedAt DESC",
            MaxRows: 25,
            Fields: ["ID", "Status", "__mj_CreatedAt"],
            ResultType: "simple",
        });
        const rows = res.Success ? res.Results ?? [] : [];
        const latestSteps = await this.batchLatestSteps(rows.map((r) => r.ID));
        const labels = this.labels();
        return rows.map((r) => ({
            agentRunId: r.ID,
            status: r.Status,
            startedAt: r.__mj_CreatedAt,
            label: labels[r.ID] ?? "Authoring a signal…",
            latestStep: latestSteps.get(r.ID) ?? null,
        }));
    }

    /** Batch-load the newest step name for each in-flight agent run in a single `RunViews` round trip. */
    private async batchLatestSteps(agentRunIds: string[]): Promise<Map<string, string | null>> {
        const byRunId = new Map<string, string | null>();
        if (agentRunIds.length === 0) return byRunId;
        const queries: RunViewParams[] = agentRunIds.map((id) => ({
            EntityName: "MJ: AI Agent Run Steps",
            ExtraFilter: `AgentRunID='${sqlString(id)}'`,
            OrderBy: "__mj_CreatedAt DESC",
            MaxRows: 1,
            Fields: ["StepName"],
            ResultType: "simple",
        }));
        const results = await new RunView().RunViews(queries);
        agentRunIds.forEach((id, idx) => {
            const res = results[idx];
            const first = res?.Success ? ((res.Results ?? []) as StepRow[])[0] : undefined;
            byRunId.set(id, first?.StepName ?? null);
        });
        return byRunId;
    }

    /** The full step timeline for a job (oldest→newest) — the transparency view when a job is expanded. */
    public async jobSteps(agentRunId: string): Promise<JobStep[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const res = await new RunView().RunView<StepTimelineRow>({
            EntityName: "MJ: AI Agent Run Steps",
            ExtraFilter: `AgentRunID='${sqlString(agentRunId)}'`,
            OrderBy: "__mj_CreatedAt ASC",
            MaxRows: 50,
            Fields: ["StepName", "Status", "__mj_CreatedAt"],
            ResultType: "simple",
        });
        const rows = res.Success ? res.Results ?? [] : [];
        return rows.map((r) => ({ name: r.StepName, status: r.Status, startedAt: r.__mj_CreatedAt }));
    }

    /** Recently-failed/cancelled jobs (with their error) so a dead run is surfaced, not silently dropped. */
    public async recentFailures(): Promise<FailedJob[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const since = new Date(Date.now() - RECENT_FAILURE_WINDOW_MS).toISOString();
        const res = await new RunView().RunView<FailedRunRow>({
            EntityName: "MJ: AI Agent Runs",
            ExtraFilter: `AgentID='${ACTIONSMITH_AGENT_ID}' AND Status IN ('Failed','Cancelled') AND __mj_CreatedAt>='${since}'`,
            OrderBy: "__mj_CreatedAt DESC",
            MaxRows: 10,
            Fields: ["ID", "Status", "CompletedAt", "__mj_CreatedAt", "ErrorMessage"],
            ResultType: "simple",
        });
        const rows = res.Success ? res.Results ?? [] : [];
        const labels = this.labels();
        return rows.map((r) => ({
            agentRunId: r.ID,
            status: r.Status,
            label: labels[r.ID] ?? "A signal job",
            finishedAt: r.CompletedAt ?? r.__mj_CreatedAt,
            error: r.ErrorMessage,
        }));
    }

    /** Cancel an in-flight job — true abort if MJAPI owns the run, else marks it Cancelled. */
    public async cancelJob(agentRunId: string): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = await this.resolveActionId(CANCEL_JOB_ACTION);
        if (!id) return { ok: false, error: "The cancel action isn't available." };
        const res = await this.actionClient().RunAction(id, [{ Name: "AgentRunID", Value: agentRunId, Type: "Input" }]);
        return res.Success ? { ok: true } : { ok: false, error: res.Message || "Couldn't cancel the job." };
    }

    /** The generated JS for the read-only code review. */
    public async getCode(actionId: string): Promise<string> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = await this.loadAction(actionId);
        return action?.Code ?? "";
    }

    /** Save edited code. Edits invalidate the prior review → drop back to Pending (re-review), so the
     *  approval gate is never bypassed. */
    public async saveCode(actionId: string, code: string): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = await this.loadAction(actionId);
        if (!action) return { ok: false, error: "Action not found." };
        action.Code = code;
        action.CodeApprovalStatus = "Pending";
        action.CodeApprovedByUserID = null;
        action.CodeApprovedAt = null;
        return (await action.Save()) ? { ok: true } : { ok: false, error: action.LatestResult?.Message || "Save failed." };
    }

    /** Sonar models the user can test a signal against (served from SonarEngineBase cache). */
    public async listModels(): Promise<TestModel[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await SonarEngineBase.Instance.Config(false);
        const rows = [...SonarEngineBase.Instance.ScoreModels].sort((a, b) =>
            (a.Name ?? "").localeCompare(b.Name ?? ""),
        );
        const md = new Metadata();
        return rows.map((r) => ({
            id: r.ID,
            name: r.Name,
            anchorEntityID: r.AnchorEntityID,
            anchorName: md.Entities.find((e) => e.ID === r.AnchorEntityID)?.Name ?? null,
            status: r.Status,
        }));
    }

    /** Bind an approved signal into a Draft model's rubric (ActionBacked Factor + Model Factor). */
    public async bindSignal(actionId: string, modelId: string, weight?: number): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = await this.resolveActionId(BIND_SIGNAL_ACTION);
        if (!id) return { ok: false, error: "The bind action isn't available." };
        const params: { Name: string; Value: string; Type: "Input" }[] = [
            { Name: "ActionID", Value: actionId, Type: "Input" },
            { Name: "ModelID", Value: modelId, Type: "Input" },
        ];
        if (weight != null) params.push({ Name: "Weight", Value: String(weight), Type: "Input" });
        const res = await this.actionClient().RunAction(id, params);
        return res.Success ? { ok: true } : { ok: false, error: res.Message || "Couldn't bind the signal." };
    }

    /** Rename a signal (and optionally its description) — library management. */
    public async renameSignal(actionId: string, name: string, description?: string): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = await this.loadAction(actionId);
        if (!action) return { ok: false, error: "Action not found." };
        action.Name = name;
        if (description != null) action.Description = description;
        return (await action.Save()) ? { ok: true } : { ok: false, error: action.LatestResult?.Message || "Rename failed." };
    }

    /** Archive a signal (Status='Disabled') — it drops out of the catalog without being hard-deleted, so
     *  any models already bound to it keep their config and it can be revived later. */
    public async archiveSignal(actionId: string): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = await this.loadAction(actionId);
        if (!action) return { ok: false, error: "Action not found." };
        action.Status = "Disabled";
        return (await action.Save()) ? { ok: true } : { ok: false, error: action.LatestResult?.Message || "Archive failed." };
    }

    /** Up to `count` representative anchor-record ids from the entity's population (for a sample test). */
    public async sampleAnchorRecords(anchorEntityID: string, count = 5): Promise<string[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const entity = new Metadata().Entities.find((e) => e.ID === anchorEntityID);
        if (!entity) return [];
        const pk = entity.FirstPrimaryKey?.Name ?? "ID";
        const res = await new RunView().RunView({ EntityName: entity.Name, MaxRows: count, Fields: [pk], ResultType: "simple" });
        const rows = res.Success ? res.Results ?? [] : [];
        return rows
            .map((r) => (r as Record<string, unknown>)[pk])
            .filter((v): v is string | number => v != null)
            .map((v) => String(v));
    }

    /** Search an anchor entity by display name → pickable options, so a test can target a KNOWN record
     *  (e.g. a specific member) rather than a random sample. Falls back to recent records on a blank query. */
    public async searchAnchorRecords(anchorEntityID: string, query: string, limit = 15): Promise<AnchorRecordOption[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const entity = new Metadata().Entities.find((e) => e.ID === anchorEntityID);
        if (!entity) return [];
        const pk = entity.FirstPrimaryKey?.Name ?? "ID";
        const nameField = entity.NameField?.Name ?? pk;
        const q = query.trim().replace(/'/g, "''");
        const res = await new RunView().RunView({
            EntityName: entity.Name,
            ExtraFilter: q ? `${nameField} LIKE '%${sqlString(q)}%'` : "",
            OrderBy: `${nameField} ASC`,
            MaxRows: limit,
            Fields: nameField === pk ? [pk] : [pk, nameField],
            ResultType: "simple",
        });
        const rows = res.Success ? res.Results ?? [] : [];
        return rows.map((r) => {
            const rec = r as Record<string, unknown>;
            return { id: String(rec[pk]), name: rec[nameField] != null ? String(rec[nameField]) : String(rec[pk]) };
        });
    }

    /** Resolve a batch of anchor record IDs to display names in one query. Used to humanize test results
     *  which come back as raw UUIDs. Falls back to the raw ID for any record that can't be resolved. */
    public async resolveAnchorNames(anchorEntityID: string, ids: string[]): Promise<Map<string, string>> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const map = new Map<string, string>();
        if (!ids.length) return map;
        const entity = new Metadata().Entities.find((e) => e.ID === anchorEntityID);
        if (!entity) return map;
        const pk = entity.FirstPrimaryKey?.Name ?? "ID";
        const nameField = entity.NameField?.Name ?? null;
        const entityCols = new Set(entity.Fields.map((f) => f.Name));
        const fields = [...new Set([pk, nameField, "FirstName", "LastName", "Name", "Email"].filter((f): f is string => !!f && entityCols.has(f)))];
        const inList = ids.map((id) => `'${sqlString(id)}'`).join(",");
        const res = await new RunView().RunView({
            EntityName: entity.Name,
            ExtraFilter: `${pk} IN (${inList})`,
            Fields: fields,
            ResultType: "simple",
        });
        const rows = res.Success ? res.Results ?? [] : [];
        for (const r of rows) {
            const rec = r as Record<string, unknown>;
            const id = String(rec[pk]);
            const pick = (k: string): string | null => { const v = rec[k]; return v != null && v !== "" ? String(v) : null; };
            const firstName = pick("FirstName");
            const lastName = pick("LastName");
            let name: string;
            if (firstName && lastName) name = `${firstName} ${lastName}`;
            else name = (nameField ? pick(nameField) : null) || firstName || lastName || pick("Name") || pick("Email") || `Record ${id.slice(0, 8)}`;
            map.set(id, name);
        }
        return map;
    }

    /** The fields of the record being scored — the "what data is this signal looking at" view for a single
     *  record. Returns the record's columns as label/value pairs (the anchor-level underlying data). */
    public async loadAnchorFields(anchorEntityID: string, recordId: string): Promise<AnchorField[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const entity = new Metadata().Entities.find((e) => e.ID === anchorEntityID);
        if (!entity) return [];
        const pk = entity.FirstPrimaryKey?.Name ?? "ID";
        const res = await new RunView().RunView({
            EntityName: entity.Name,
            ExtraFilter: `${pk}='${sqlString(recordId)}'`,
            MaxRows: 1,
            ResultType: "simple",
        });
        const row = res.Success && res.Results?.length ? (res.Results[0] as Record<string, unknown>) : null;
        if (!row) return [];
        // Drop MJ housekeeping columns; keep meaningful, non-empty fields the signal might read.
        return Object.entries(row)
            .filter(([k, v]) => !k.startsWith("__mj_") && v != null && v !== "")
            .map(([name, value]) => ({ name, value: String(value).slice(0, 120) }));
    }

    /**
     * Test a signal across a SAMPLE of anchor records via `Sonar: Test Signal` — which runs the code on
     * an ephemeral Approved copy (so a still-Pending signal can be tested BEFORE approval) and returns the
     * per-record results in a Both `Result` that round-trips to the browser. One call covers all samples.
     * `asOf` (ISO date) tests the signal as of a historical instant; omit for "now".
     */
    public async testSignal(actionId: string, anchorRecordIds: string[], asOf?: string | null, anchorEntityId?: string | null): Promise<SignalSampleRow[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!anchorRecordIds.length) return [];
        const id = await this.resolveActionId(TEST_SIGNAL_ACTION);
        const fail = (error: string): SignalSampleRow[] =>
            anchorRecordIds.map((anchorRecordId) => ({ anchorRecordId, value: null, explanation: null, error }));
        if (!id) return fail("The test action isn't available.");
        const params = [
            { Name: "TargetActionID", Value: actionId, Type: "Input" as const },
            { Name: "AnchorRecordIDs", Value: JSON.stringify(anchorRecordIds), Type: "Input" as const },
        ];
        if (asOf) params.push({ Name: "AsOf", Value: asOf, Type: "Input" as const });
        if (anchorEntityId) params.push({ Name: "AnchorEntityID", Value: anchorEntityId, Type: "Input" as const });
        const res = await this.actionClient().RunAction(id, params);
        if (!res.Success) return fail(res.Message || "Test run failed.");
        const out = extractActionResult<{ rows?: SignalSampleRow[] }>(res) ?? {};
        const byId = new Map((out.rows ?? []).map((r) => [r.anchorRecordId, r]));
        return anchorRecordIds.map(
            (anchorRecordId) => byId.get(anchorRecordId) ?? { anchorRecordId, value: null, explanation: null, error: "No result returned." },
        );
    }

    /** Approve the code (governance gate) — the engine only scores Approved action-factors. */
    public async approve(actionId: string): Promise<{ ok: boolean; error?: string }> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const md = new Metadata();
        const action = await this.loadAction(actionId);
        if (!action) return { ok: false, error: "Action not found." };
        action.CodeApprovalStatus = "Approved";
        action.CodeApprovedByUserID = md.CurrentUser.ID;
        action.CodeApprovedAt = new Date();
        return (await action.Save()) ? { ok: true } : { ok: false, error: action.LatestResult?.Message || "Approve failed." };
    }

    /** Cap columns listed per related entity so a wide table can't bloat the prompt. */
    private static readonly MAX_CONTEXT_COLUMNS = 24;

    /** Describe the anchor's schema for ActionSmith: the anchor entity (whose PK is AnchorRecordID) plus
     *  every business entity that references it, with the link field + columns. This is the grounding that
     *  stops the agent guessing which entity to Load. Returns null if the anchor can't be resolved. */
    private buildAnchorContext(anchorEntityID: string): string | null {
        const md = new Metadata();
        const anchor = md.Entities.find((e) => e.ID === anchorEntityID);
        if (!anchor) return null;
        const pk = anchor.FirstPrimaryKey?.Name ?? "ID";
        const related = this.relatedSources(md, anchorEntityID);
        const lines = [
            `ANCHOR ENTITY: '${anchor.Name}'. AnchorRecordID is this entity's '${pk}' (its primary key).`,
            `Start from the anchor: utilities.entity.Load('${anchor.Name}', AnchorRecordID).`,
        ];
        if (related.length) {
            lines.push(
                `Related entities that reference this anchor (read them with utilities.rv.RunView where the link field = AnchorRecordID; do NOT Load them by AnchorRecordID — it is not their key):`,
                ...related.map((r) => `- '${r.entityName}' (link field: ${r.viaField}) — columns: ${r.columns.join(", ")}`),
            );
        } else {
            lines.push(`No child entities reference this anchor directly — read the fields off the anchor record itself.`);
        }
        return lines.join("\n");
    }

    /** Business entities with a foreign key pointing at the anchor (the one-to-many sources a signal reads),
     *  each with its link field + columns. Mirrors the server-side List Related Entities scoping: skips the
     *  MJ system schemas so only real business data is offered. */
    private relatedSources(md: Metadata, anchorEntityID: string): { entityName: string; viaField: string; columns: string[] }[] {
        const sources: { entityName: string; viaField: string; columns: string[] }[] = [];
        for (const entity of md.Entities) {
            if (entity.ID === anchorEntityID || !IsBusinessEntity(entity)) continue;
            const link = entity.Fields.find((f) => f.RelatedEntityID === anchorEntityID);
            if (!link) continue;
            sources.push({ entityName: entity.Name, viaField: link.Name, columns: this.columnNames(entity) });
        }
        return sources.sort((a, b) => a.entityName.localeCompare(b.entityName));
    }

    /** Non-system column names on an entity, capped so a wide table can't blow up the prompt. */
    private columnNames(entity: EntityInfo): string[] {
        const cols = entity.Fields.filter((f) => !f.Name.startsWith("__mj_")).map((f) => f.Name);
        return cols.length > SonarFactorSmithService.MAX_CONTEXT_COLUMNS
            ? [...cols.slice(0, SonarFactorSmithService.MAX_CONTEXT_COLUMNS), `…(+${cols.length - SonarFactorSmithService.MAX_CONTEXT_COLUMNS} more)`]
            : cols;
    }

    private async loadAction(actionId: string): Promise<MJActionEntity | null> {
        const action = await new Metadata().GetEntityObject<MJActionEntity>("MJ: Actions");
        await action.Load(actionId);
        return action.IsSaved ? action : null;
    }

    // ---- signal code versions (history / diff / rollback) ----
    /** Captured versions for a signal, newest first. */
    public versions(actionId: string): SignalVersion[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.versionStore()[actionId] ?? [];
    }

    /** Snapshot the code as a new version IF it differs from the latest one kept. Newest-first; capped. */
    public recordVersion(actionId: string, code: string, note: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!code) return;
        const store = this.versionStore();
        const list = store[actionId] ?? [];
        if (list.length && list[0].code === code) return; // no change since the last snapshot
        list.unshift({ savedAt: new Date().toISOString(), code, note });
        store[actionId] = list.slice(0, MAX_VERSIONS);
        try { localStorage.setItem(VERSIONS_KEY, JSON.stringify(store)); } catch { /* quota — history is best-effort */ }
    }

    private versionStore(): Record<string, SignalVersion[]> {
        try { return JSON.parse(localStorage.getItem(VERSIONS_KEY) ?? "{}"); } catch { return {}; }
    }

    // ---- local job labels ----
    private labels(): Record<string, string> {
        try { return JSON.parse(localStorage.getItem(LABELS_KEY) ?? "{}"); } catch { return {}; }
    }
    private rememberLabel(agentRunId: string, description: string): void {
        const all = this.labels();
        all[agentRunId] = description.length > 70 ? description.slice(0, 68) + "…" : description;
        try { localStorage.setItem(LABELS_KEY, JSON.stringify(all)); } catch { /* quota — labels are best-effort */ }
    }

    private actionClient(): GraphQLActionClient {
        return new GraphQLActionClient(Metadata.Provider as GraphQLDataProvider);
    }

    private async resolveActionId(name: string): Promise<string | null> {
        const cached = this.actionIdCache.get(name);
        if (cached) return cached;
        const provider = Metadata.Provider as GraphQLDataProvider;
        await ActionEngineBase.Instance.Config(false, provider.CurrentUser, provider);
        let action = ActionEngineBase.Instance.Actions.find((a) => a.Name === name);
        if (!action) {
            await ActionEngineBase.Instance.Config(true, provider.CurrentUser, provider);
            action = ActionEngineBase.Instance.Actions.find((a) => a.Name === name);
        }
        if (action) this.actionIdCache.set(name, action.ID);
        return action?.ID ?? null;
    }
}
