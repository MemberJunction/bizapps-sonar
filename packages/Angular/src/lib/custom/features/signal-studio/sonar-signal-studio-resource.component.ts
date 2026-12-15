import { Component, OnDestroy, computed, inject, signal } from "@angular/core";
import { RegisterClass } from "@memberjunction/global";
import { BaseResourceComponent } from "@memberjunction/ng-shared";
import { ResourceData } from "@memberjunction/core-entities";
import { SonarFactorSmithService, InFlightJob, TestModel, SignalSampleRow, JobStep, FailedJob, AnchorRecordOption, AnchorField, SignalVersion } from "../../core/services/sonar-factor-smith.service";

/** One line of a rendered diff between two code versions. */
interface DiffRow { type: "ctx" | "add" | "del"; text: string }
import { ActionCatalogService, FactorAction } from "../../core/services/action-catalog.service";

/**
 * Signal Studio — the async workspace for authoring custom (code-backed) scoring signals (plans §5/§12).
 * Three rails: the pipeline (in-flight → review → library) on the left, the code workbench in the
 * centre, and the generator on the right. Commission a signal → ActionSmith writes + tests the code in
 * the BACKGROUND (fired detached, observed by polling its AIAgentRun) → review/edit the code, test it on
 * a sample record from a chosen model's anchor, and approve it into the catalog. Editing approved code
 * sends it back to Pending (the approval gate is never bypassed). DriverClass = 'SonarSignalStudioResource'.
 */
@RegisterClass(BaseResourceComponent, "SonarSignalStudioResource")
@Component({
    standalone: false,
    selector: "sonar-signal-studio-resource",
    templateUrl: "./sonar-signal-studio-resource.component.html",
    styleUrls: ["../../shared/styles/sonar-shell.css", "./sonar-signal-studio-resource.component.css"],
})
export class SonarSignalStudioResourceComponent extends BaseResourceComponent implements OnDestroy {
    private readonly smith = inject(SonarFactorSmithService);
    private readonly catalog = inject(ActionCatalogService);

    public description = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Anchor the new signal is bound to (its PK becomes AnchorRecordID). A signal is authored against ONE
     *  anchor entity so the agent knows what it's scoring — rigid, but it's what makes the code correct. */
    public commissionAnchorId: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public editCode = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public refineFeedback = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public selectedModelId: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public sampleSize = 5;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Richer testing: target a random sample OR one named record, optionally as of a past date. */
    public recordQuery = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public asOfDate = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Bind + manage: target model for binding, its weight, the library filter, inline-rename buffer. */
    public bindModelId: string | null = null;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public bindWeight = 0.25;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public librarySearch = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public renameName = "";  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly inFlight = signal<InFlightJob[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly failures = signal<FailedJob[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly review = signal<FactorAction[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly library = signal<FactorAction[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly selected = signal<FactorAction | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly code = signal<string>("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly testRows = signal<SignalSampleRow[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly recordNameMap = signal<Map<string, string>>(new Map());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly models = signal<TestModel[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly sampleAnchorIds = signal<string[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Richer-testing state: sample vs specific-record mode, the record search + pick, and the picked
     *  record's fields (the "what data is this signal looking at" view). */
    public readonly testMode = signal<"sample" | "record">("sample");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly recordOptions = signal<AnchorRecordOption[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly selectedRecord = signal<AnchorRecordOption | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly searchingRecords = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly anchorFields = signal<AnchorField[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Sample-size options for the test run. */
    public readonly sampleSizes = [1, 5, 10, 25];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Job-transparency view: which in-flight job is expanded + its loaded step timeline. */
    public readonly expandedJobId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly expandedSteps = signal<JobStep[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly loadingSteps = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly cancellingIds = signal<string[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Failures the user has dismissed this session (local — they stay gone until the page reloads). */
    private readonly dismissedFailures = new Set<string>();

    public readonly binding = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly renamingId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly archivingId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /**
     * Version history is HIDDEN for now. The UI (panel, LCS diff, rollback) is storage-agnostic and
     * complete; only the backend needs to move from per-browser localStorage to a DB table so a HOSTED,
     * multi-user MJ instance shares one history. Flip this to true once the server-side version store
     * lands (then swap SonarFactorSmithService.versions/recordVersion to hit the DB). Until then we neither
     * render the panel nor write any localStorage, so nothing half-baked ships.
     */
    public readonly historyEnabled = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Version history snapshots of this signal's code + the one being diffed vs current. */
    public readonly history = signal<SignalVersion[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly showHistory = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly diffVersion = signal<SignalVersion | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly commissioning = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly testing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly approving = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly editing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly saving = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly refining = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly notice = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Whether the center stage is showing the commission form vs the workbench/empty state. */
    public readonly showCommission = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public openCommission(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.showCommission.set(true);
        this.selected.set(null);
    }

    /** Only AI-authored Runtime signals can be edited/approved (compiled ones live in code). */
    public readonly isEditable = computed(() => this.selected()?.kind === "runtime");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly isApproved = computed(() => this.selected()?.approvalStatus === "Approved");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** A method (not a computed): selectedModelId is a plain [ngModel]-bound property, not a signal, so a
     *  computed would memoise at null and never invalidate. Re-evaluated each change-detection pass. */
    public selectedModel(): TestModel | null { return this.models().find((m) => m.id === this.selectedModelId) ?? null; }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Roll the per-record test results into a verdict that drives the guardrails + summary banner. */
    public readonly testSummary = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const rows = this.testRows();
        if (!rows.length) return null;
        const failed = rows.filter((r) => r.error).length;
        const withValue = rows.filter((r) => r.value != null).length;
        const firstError = rows.find((r) => r.error)?.error ?? null;
        const state: "ok" | "errored" | "empty" = failed > 0 ? "errored" : withValue === 0 ? "empty" : "ok";
        return { total: rows.length, failed, withValue, firstError, state };
    });

    /** Guardrail: a Pending signal can only be approved after a test that actually produced values for
     *  the sample with NO errors — you can't approve code you haven't seen run cleanly. */
    public readonly canApprove = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const s = this.testSummary();
        return this.isEditable() && !this.isApproved() && !this.editing() && s !== null && s.state === "ok";
    });

    /** Unified line diff between the version under inspection and the current code (added/removed/context). */
    public readonly diffRows = computed<DiffRow[]>(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const v = this.diffVersion();
        if (!v) return [];
        return this.computeDiff(v.code, this.code());
    });

    /** Distinct anchor entities across all models — the set a new signal can be bound to. A signal targets
     *  ONE anchor (its PK is the AnchorRecordID the code scores), so this is the commission-form picker. */
    public readonly anchors = computed<{ id: string; name: string }[]>(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const seen = new Map<string, string>();
        for (const m of this.models()) {
            if (m.anchorEntityID && !seen.has(m.anchorEntityID)) seen.set(m.anchorEntityID, m.anchorName ?? "Anchor");
        }
        return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    });

    /** Only Draft models can take a new factor (published config is immutable) — the bind targets. */
    public readonly bindableModels = computed(() => this.models().filter((m) => m.status === "Draft"));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** All non-Archived models are valid test targets — Archived ones are decommissioned config. */
    public readonly testableModels = computed(() => this.models().filter((m) => m.status !== "Archived"));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Library filtered by the search box (name match) — keeps a long catalog navigable. A method, not a
     *  computed: librarySearch is a plain [(ngModel)] property, so a computed wouldn't invalidate on type. */
    public filteredLibrary(): FactorAction[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const q = this.librarySearch.trim().toLowerCase();
        return q ? this.library().filter((a) => a.name.toLowerCase().includes(q)) : this.library();
    }

    /** Plain-English commission starters — click to fill the box (prompting is the hardest part). */
    public readonly examples: ReadonlyArray<{ label: string; text: string }> = [  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        { label: "Activity streak", text: "The longest streak of consecutive months a member registered for an event. Reads Event Registrations on the Members anchor; returns the streak length in months." },
        { label: "Recency decay", text: "A recency-weighted engagement score where more recent event registrations count for more, using an exponential decay with a 90-day half-life relative to AsOf. Reads Event Registrations." },
        { label: "Open→send ratio", text: "The ratio of email opens to email sends over the last 90 days (0 when there were no sends). Reads Email Engagements on the Members anchor." },
    ];
    public useExample(text: string): void { this.description = text; }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    private poll: ReturnType<typeof setInterval> | null = null;
    private refreshing = false;

    public async GetResourceDisplayName(_data: ResourceData): Promise<string> { return "Signal Studio"; }
    public async GetResourceIconClass(_data: ResourceData): Promise<string> { return "fa-solid fa-hammer"; }

    public override ngOnInit(): void {
        super.ngOnInit();
        void this.smith.listModels().then((m) => this.models.set(m));
        void this.refresh().finally(() => this.NotifyLoadComplete());
        this.poll = setInterval(() => void this.refresh(), 6000);
    }

    public ngOnDestroy(): void {
        if (this.poll) clearInterval(this.poll);
    }

    /** Pull in-flight jobs + the catalog, split into Review (authored, pending) vs Library. */
    public async refresh(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.refreshing) return;
        this.refreshing = true;
        try {
            const [status, cat] = await Promise.all([
                this.smith.loadJobStatus(),
                this.catalog.listFactorActions(true),
            ]);
            const jobs = status.inFlight;
            const fails = status.failures;
            this.inFlight.set(jobs);
            this.failures.set(fails.filter((f) => !this.dismissedFailures.has(f.agentRunId)));
            this.review.set(cat.filter((a) => a.kind === "runtime" && a.approvalStatus !== "Approved"));
            this.library.set(cat.filter((a) => !(a.kind === "runtime" && a.approvalStatus !== "Approved")));
            // If the expanded job is still in flight, keep its step timeline fresh on each poll.
            const open = this.expandedJobId();
            if (open && jobs.some((j) => j.agentRunId === open)) this.expandedSteps.set(await this.smith.jobSteps(open));
            // Keep the open signal's metadata fresh (status may have flipped on a poll).
            const sel = this.selected();
            if (sel) this.selected.set(cat.find((a) => a.id === sel.id) ?? sel);
        } finally {
            this.refreshing = false;
        }
    }

    /** Expand/collapse a job's step timeline (the transparency view into a long-running run). */
    public async toggleJob(job: InFlightJob): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.expandedJobId() === job.agentRunId) {
            this.expandedJobId.set(null);
            this.expandedSteps.set([]);
            return;
        }
        this.expandedJobId.set(job.agentRunId);
        this.expandedSteps.set([]);
        this.loadingSteps.set(true);
        try {
            this.expandedSteps.set(await this.smith.jobSteps(job.agentRunId));
        } finally {
            this.loadingSteps.set(false);
        }
    }

    /** Stop an in-flight job (true abort if MJAPI owns it, else marked Cancelled). */
    public async cancel(job: InFlightJob): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.cancellingIds().includes(job.agentRunId)) return;
        this.cancellingIds.update((ids) => [...ids, job.agentRunId]);
        try {
            const res = await this.smith.cancelJob(job.agentRunId);
            this.notice.set(res.ok ? `Cancelled “${job.label}”.` : res.error ?? "Couldn't cancel the job.");
            await this.refresh();
        } finally {
            this.cancellingIds.update((ids) => ids.filter((id) => id !== job.agentRunId));
        }
    }

    public isCancelling(agentRunId: string): boolean { return this.cancellingIds().includes(agentRunId); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Dismiss a surfaced failure (local — it won't reappear until the page reloads). */
    public dismissFailure(agentRunId: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.dismissedFailures.add(agentRunId);
        this.failures.update((f) => f.filter((x) => x.agentRunId !== agentRunId));
    }

    public async commission(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const desc = this.description.trim();
        if (!desc || !this.commissionAnchorId || this.commissioning()) return;
        this.commissioning.set(true);
        this.notice.set(null);
        try {
            const res = await this.smith.startJob(desc, this.commissionAnchorId);
            if (res.ok) {
                this.notice.set("Job started — ActionSmith is writing it in the background. It'll appear under “For review” when ready.");
                this.description = "";
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Couldn't start the job.");
            }
        } finally {
            this.commissioning.set(false);
        }
    }

    /** Open a signal (review OR library) into the centre workbench. */
    public async select(action: FactorAction): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.showCommission.set(false);
        this.selected.set(action);
        this.editing.set(false);
        this.testRows.set([]);
        this.anchorFields.set([]);
        this.showHistory.set(false);
        this.diffVersion.set(null);
        this.code.set("");
        const code = await this.smith.getCode(action.id);
        this.code.set(code);
        // Snapshot what we're seeing — captures commissions and AI refines (server-side) the first time
        // they're viewed; recordVersion dedups so re-opening unchanged code is a no-op. Gated off until the
        // DB-backed store lands (see historyEnabled) so we don't write per-browser history meanwhile.
        if (this.historyEnabled && action.kind === "runtime" && code) {
            const note = this.smith.versions(action.id).length ? "Updated (refine/edit)" : "Initial version";
            this.smith.recordVersion(action.id, code, note);
        }
        this.history.set(this.historyEnabled ? this.smith.versions(action.id) : []);
    }

    /** Pick a test model → resolve a sample of anchor records, and clear any record-mode selection. */
    public async onModelChange(modelId: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.selectedModelId = modelId;
        this.selectedRecord.set(null);
        this.recordOptions.set([]);
        this.recordQuery = "";
        this.anchorFields.set([]);
        await this.resolveSample();
    }

    /** Re-resolve the sample when the sample size changes. */
    public async onSampleSizeChange(size: number): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.sampleSize = size;
        await this.resolveSample();
    }

    private async resolveSample(): Promise<void> {
        this.testRows.set([]);
        this.sampleAnchorIds.set([]);
        const model = this.models().find((m) => m.id === this.selectedModelId);
        if (model) this.sampleAnchorIds.set(await this.smith.sampleAnchorRecords(model.anchorEntityID, this.sampleSize));
    }

    /** Switch between testing a random sample and a single named record. */
    public setTestMode(mode: "sample" | "record"): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.testMode.set(mode);
        this.testRows.set([]);
        this.anchorFields.set([]);
    }

    /** Search the selected model's anchor entity by name for the record picker. */
    public async searchRecords(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const model = this.models().find((m) => m.id === this.selectedModelId);
        if (!model) return;
        this.searchingRecords.set(true);
        try {
            this.recordOptions.set(await this.smith.searchAnchorRecords(model.anchorEntityID, this.recordQuery));
        } finally {
            this.searchingRecords.set(false);
        }
    }

    /** Pick a specific record to test against. */
    public pickRecord(opt: AnchorRecordOption): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.selectedRecord.set(opt);
        this.recordOptions.set([]);
        this.recordQuery = opt.name;
        this.testRows.set([]);
        this.anchorFields.set([]);
    }

    /** The record ids the next test run will cover, given the current mode. */
    private testTargetIds(): string[] {
        if (this.testMode() === "record") {
            const rec = this.selectedRecord();
            return rec ? [rec.id] : [];
        }
        return this.sampleAnchorIds();
    }
    public readonly canRunTest = computed(() => this.testTargetIds().length > 0 && !this.testing() && !this.editing());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public async runTest(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        const ids = this.testTargetIds();
        if (!action || !ids.length || this.testing()) return;
        this.testing.set(true);
        this.testRows.set([]);
        this.recordNameMap.set(new Map());
        this.anchorFields.set([]);
        const asOf = this.asOfDate ? new Date(this.asOfDate).toISOString() : null;
        try {
            const model = this.models().find((m) => m.id === this.selectedModelId);
            const rows = await this.smith.testSignal(action.id, ids, asOf, model?.anchorEntityID);
            this.testRows.set(rows);
            if (model) {
                this.recordNameMap.set(await this.smith.resolveAnchorNames(model.anchorEntityID, rows.map((r) => r.anchorRecordId)));
                if (this.testMode() === "record" && ids.length === 1) {
                    this.anchorFields.set(await this.smith.loadAnchorFields(model.anchorEntityID, ids[0]));
                }
            }
        } catch (e: unknown) {
            const error = e instanceof Error ? e.message : String(e);
            this.testRows.set(ids.map((anchorRecordId) => ({ anchorRecordId, value: null, explanation: null, error })));
        } finally {
            this.testing.set(false);
        }
    }

    public startEdit(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.editCode = this.code();
        this.editing.set(true);
        this.showRefine.set(false);
    }
    public cancelEdit(): void { this.editing.set(false); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly showRefine = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public toggleRefine(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.refineFeedback = "";
        this.showRefine.update((v) => !v);
        this.editing.set(false);
    }

    /** Open the refine box pre-seeded with the test failure, so the agent fixes the exact problem. */
    public fixWithAI(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const s = this.testSummary();
        const seed = s?.firstError
            ? `The test failed with: "${s.firstError}". Fix the code so it runs and returns a numeric Value (and a short Explanation) for each member.`
            : s?.state === "empty"
              ? "The test produced no value for any member. Fix the code so it returns a numeric Value where data exists."
              : "";
        this.refineFeedback = seed;
        this.editing.set(false);
        this.showRefine.set(true);
    }

    /** Reprompt ActionSmith to improve the selected signal in place (rewrites + self-tests → Pending). */
    public async refine(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        const feedback = this.refineFeedback.trim();
        if (!action || !feedback || this.refining()) return;
        this.refining.set(true);
        try {
            const res = await this.smith.refineSignal(action.id, feedback);
            if (res.ok) {
                this.notice.set(`Refining “${action.name}” in the background — it'll update here and drop to Pending when ready.`);
                this.refineFeedback = "";
                this.showRefine.set(false);
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Couldn't start the refine.");
            }
        } finally {
            this.refining.set(false);
        }
    }

    /** Save edited code — re-review (back to Pending) so the approval gate holds. */
    public async saveEdit(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action || this.saving()) return;
        this.saving.set(true);
        try {
            const res = await this.smith.saveCode(action.id, this.editCode);
            if (res.ok) {
                this.code.set(this.editCode);
                if (this.historyEnabled) {
                    this.smith.recordVersion(action.id, this.editCode, "Manual edit");
                    this.history.set(this.smith.versions(action.id));
                }
                this.editing.set(false);
                this.testRows.set([]);
                this.notice.set(`Saved “${action.name}” — back to Pending for re-review.`);
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Save failed.");
            }
        } finally {
            this.saving.set(false);
        }
    }

    public async approve(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action || this.approving()) return;
        this.approving.set(true);
        try {
            const res = await this.smith.approve(action.id);
            if (res.ok) {
                this.notice.set(`“${action.name}” approved — it's in the Library, ready to bind in any model.`);
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Approve failed.");
            }
        } finally {
            this.approving.set(false);
        }
    }

    /** Bind the selected (approved) signal into the chosen Draft model's rubric. */
    public async bind(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action || !this.bindModelId || this.binding()) return;
        this.binding.set(true);
        try {
            const res = await this.smith.bindSignal(action.id, this.bindModelId, this.bindWeight);
            if (res.ok) {
                const model = this.models().find((m) => m.id === this.bindModelId);
                this.notice.set(`Added “${action.name}” to ${model?.name ?? "the model"} (weight ${this.bindWeight}). Tune it in the model builder.`);
                this.bindModelId = null;
            } else {
                this.notice.set(res.error ?? "Couldn't bind the signal.");
            }
        } finally {
            this.binding.set(false);
        }
    }

    /** Begin an inline rename of the selected signal. */
    public startRename(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action) return;
        this.renameName = action.name;
        this.renamingId.set(action.id);
    }
    public cancelRename(): void { this.renamingId.set(null); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Save the inline rename. */
    public async saveRename(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        const name = this.renameName.trim();
        if (!action || !name || this.renamingId() !== action.id) return;
        const res = await this.smith.renameSignal(action.id, name);
        if (res.ok) {
            this.renamingId.set(null);
            this.notice.set(`Renamed to “${name}”.`);
            await this.refresh();
        } else {
            this.notice.set(res.error ?? "Rename failed.");
        }
    }

    /** Archive (Disabled) the selected signal — drops it from the catalog without hard-deleting. */
    public async archive(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action || this.archivingId()) return;
        this.archivingId.set(action.id);
        try {
            const res = await this.smith.archiveSignal(action.id);
            if (res.ok) {
                this.notice.set(`Archived “${action.name}”. Models already using it keep their config.`);
                this.selected.set(null);
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Archive failed.");
            }
        } finally {
            this.archivingId.set(null);
        }
    }

    /** Show/hide the version-history panel. */
    public toggleHistory(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.showHistory.update((v) => !v);
        if (!this.showHistory()) this.diffVersion.set(null);
    }

    /** Diff a chosen version against the current code (toggle off if it's already open). */
    public viewDiff(version: SignalVersion): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.diffVersion.set(this.diffVersion() === version ? null : version);
    }

    /** Roll the signal back to a chosen version's code — saved like any edit, so it lands Pending. */
    public async rollback(version: SignalVersion): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const action = this.selected();
        if (!action || this.saving()) return;
        this.saving.set(true);
        try {
            const res = await this.smith.saveCode(action.id, version.code);
            if (res.ok) {
                this.code.set(version.code);
                this.smith.recordVersion(action.id, version.code, "Rolled back");
                this.history.set(this.smith.versions(action.id));
                this.diffVersion.set(null);
                this.testRows.set([]);
                this.notice.set(`Rolled “${action.name}” back to the ${this.relativeTime(version.savedAt)} version — back to Pending.`);
                await this.refresh();
            } else {
                this.notice.set(res.error ?? "Rollback failed.");
            }
        } finally {
            this.saving.set(false);
        }
    }

    /**
     * Unified line diff (LCS) between two code snapshots — context/added/removed rows. Small inputs
     * (a factor's code), so the O(n·m) table is fine; keeps us off a diff dependency.
     */
    private computeDiff(oldCode: string, newCode: string): DiffRow[] {
        const a = oldCode.split("\n");
        const b = newCode.split("\n");
        const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
        for (let i = a.length - 1; i >= 0; i--) {
            for (let j = b.length - 1; j >= 0; j--) {
                lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
            }
        }
        const rows: DiffRow[] = [];
        let i = 0, j = 0;
        while (i < a.length && j < b.length) {
            if (a[i] === b[j]) { rows.push({ type: "ctx", text: a[i] }); i++; j++; }
            else if (lcs[i + 1][j] >= lcs[i][j + 1]) { rows.push({ type: "del", text: a[i] }); i++; }
            else { rows.push({ type: "add", text: b[j] }); j++; }
        }
        while (i < a.length) rows.push({ type: "del", text: a[i++] });
        while (j < b.length) rows.push({ type: "add", text: b[j++] });
        return rows;
    }

    /** Coarse "x minutes/hours/days ago" for version labels. */
    public relativeTime(iso: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const ms = Date.now() - new Date(iso).getTime();
        const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
        if (d > 0) return `${d}d ago`;
        if (h > 0) return `${h}h ago`;
        if (m > 0) return `${m}m ago`;
        return "just now";
    }

    public elapsed(startedAt: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const ms = Date.now() - new Date(startedAt).getTime();
        const m = Math.floor(ms / 60000);
        const s = Math.floor((ms % 60000) / 1000);
        return m > 0 ? `${m}m ${s}s` : `${s}s`;
    }
}
