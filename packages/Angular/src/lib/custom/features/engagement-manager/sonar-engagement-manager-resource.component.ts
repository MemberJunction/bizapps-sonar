import { Component, computed, effect, inject, signal } from "@angular/core";
import { CompositeKey, EntityInfo, Metadata } from "@memberjunction/core";
import { RegisterClass, UUIDsEqual } from "@memberjunction/global";
import { BaseResourceComponent, NavigationService } from "@memberjunction/ng-shared";
import { ResourceData } from "@memberjunction/core-entities";
import { ScoreModelService } from "../../core/services/score-model.service";
import { FactorService } from "../../core/services/factor.service";
import { BandSlice, MemberSuggestion, ScoreContribution, ScoreHistoryPoint, ScoreReadService, ScoredMember, TrendDirection } from "../../core/services/score-read.service";
import { CurrentModelService } from "../../core/services/current-model.service";
import { SonarDataBusService } from "../../core/services/sonar-data-bus.service";
import { SonarToggleOption } from "../../shared/filter-bar/sonar-toggle-filter.component";
import { SonarRange } from "../../shared/filter-bar/sonar-range-filter.component";
import { toCsv, downloadCsv } from "../../core/services/csv.util";


/**
 * Engagement Manager — the read surface for the people who act on scores. Scoped to the
 * current model (shared rail): a band summary, a triage list of the lowest-scoring members
 * (worst first), and a per-member explainability drawer driven by the persisted score's
 * factor contributions. DriverClass = 'SonarEngagementManagerResource'.
 *
 * Reads PERSISTED scores via {@link ScoreReadService} (written by Recompute). Triage + the
 * explainability drawer + cohort CSV export ship in v1; the action/intervention layer is Phase 2+
 * (un-shipped — its engine/action code stays dormant behind the dropped Action Layer migration).
 */
@RegisterClass(BaseResourceComponent, "SonarEngagementManagerResource")
@Component({
    standalone: false,
    selector: "sonar-engagement-manager-resource",
    templateUrl: "./sonar-engagement-manager-resource.component.html",
    styleUrls: ["../../shared/styles/sonar-shell.css", "./sonar-engagement-manager-resource.component.css"],
})
export class SonarEngagementManagerResourceComponent extends BaseResourceComponent {
    private readonly modelService = inject(ScoreModelService);
    private readonly factorService = inject(FactorService);
    private readonly scoreRead = inject(ScoreReadService);
    public readonly current = inject(CurrentModelService);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private readonly bus = inject(SonarDataBusService);
    private readonly navigation = inject(NavigationService);

    // --- active view tab ---
    public readonly activeTab = signal<'triage' | 'movers'>('triage');  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly modelName = signal("—");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly loaded = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly hasModel = computed(() => !!this.current.modelId());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly tiles = signal<BandSlice[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly members = signal<ScoredMember[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly selected = signal<ScoredMember | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly contributions = signal<ScoreContribution[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly loadingDrawer = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Triage list is fetching (drives the skeleton that mirrors the rows). */
    public readonly loadingMembers = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** A load failed (drives the error state); null when healthy. */
    public readonly error = signal<string | null>(null);
    /** The cohort CSV export is in flight (drives the Export button's spinner/disabled state). */
    public readonly exporting = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** A manual refresh is in flight (drives the Refresh button's spinner/disabled state). */
    public readonly refreshing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Fixed placeholder rows for the loading skeleton (mirrors the triage list). */
    public readonly skeletonRows = [0, 1, 2, 3, 4, 5, 6, 7];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** The model's current published version number — members scored under an older version are stale. */
    public readonly currentVersionNumber = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The selected member's score came from an older version than the model's current one. */
    public readonly selectedStale = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const m = this.selected();
        const cur = this.currentVersionNumber();
        return !!m && m.versionNumber != null && cur != null && m.versionNumber !== cur;
    });

    // --- score history (sparkline) + movers since last run ---
    public readonly history = signal<ScoreHistoryPoint[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly movers = signal<{ risers: ScoredMember[]; fallers: ScoredMember[] }>({ risers: [], fallers: [] });  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly showMovers = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly hasMovers = computed(() => this.movers().risers.length > 0 || this.movers().fallers.length > 0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** SVG sparkline geometry from the selected member's history (null if < 2 points to draw). */
    public readonly spark = computed(() => this.buildSpark(this.history()));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** All signal names in the model's rubric (to spot ones the member has no data for). */
    public readonly rubricNames = signal<string[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- triage pagination + band filter (server-side) ---
    private static readonly PAGE_SIZE = 50;
    public readonly page = signal(0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly total = signal(0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Active band filter (a clicked tile), or null for "all bands". */
    public readonly selectedBand = signal<BandSlice | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly pageStart = computed(() => this.total() === 0 ? 0 : this.page() * SonarEngagementManagerResourceComponent.PAGE_SIZE + 1);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly pageEnd = computed(() => Math.min((this.page() + 1) * SonarEngagementManagerResourceComponent.PAGE_SIZE, this.total()));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly hasPrev = computed(() => this.page() > 0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly hasNext = computed(() => this.pageEnd() < this.total());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- triage filters (server-side, compose with the band tile) ---
    public readonly nameQuery = signal("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly minScore = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly maxScore = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly sortDir = signal<"asc" | "desc">("asc");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private readonly anchorEntityId = signal<string | null>(null);
    /** The model's anchor entity (People, Organizations, …) — what every scored row's
     *  `anchorRecordId` points at. Null until the model is loaded or if the entity is unknown. */
    private readonly anchorEntity = computed<EntityInfo | null>(() => {
        const id = this.anchorEntityId();
        return id ? new Metadata().Entities.find((e) => UUIDsEqual(e.ID, id)) ?? null : null;
    });
    /** The scored record can be opened: the anchor entity is known and keyed by a single field
     *  (a scored row carries one anchor id, so a composite key could not be rebuilt from it). */
    public readonly canOpenRecord = computed(() => this.anchorEntity()?.PrimaryKeys.length === 1);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** When a suggestion is picked, pin to that exact anchor record (overrides the name substring). */
    private readonly pinnedAnchorId = signal<string | null>(null);

    // --- name-search typeahead suggestions (the shared FilterBar owns the menu + keyboard) ---
    public readonly suggestions = signal<MemberSuggestion[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Sort toggle options (worst-first ↔ best-first) for the shared SonarToggleFilter. */
    public readonly sortAsc: SonarToggleOption = { value: "asc", label: "↑ Worst first", title: "Worst first — click for best first" };  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly sortDesc: SonarToggleOption = { value: "desc", label: "↓ Best first", title: "Best first — click for worst first" };  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Rubric signals with NO contribution for the selected member — the engine scores these as
     *  0 but still counts their weight, which drags the score down (the hidden reason a score can
     *  be lower than the member's rank on the signals they do have). */
    public readonly missingSignals = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const present = new Set(this.contributions().map((c) => c.label));
        return this.rubricNames().filter((n) => !present.has(n));
    });

    // ── Cross-surface invalidation ─────────────────────────────────────────────
    /**
     * Bus revision this surface's contents already reflect, per model. A model absent from the map
     * has never been shown, so its first sighting is NOT a change — its own load path is handling it.
     */
    private readonly seenRevision = new Map<string, number>();

    /** Combined revision of everything that would change what this surface shows for a model. */
    private busRevision(modelId: string): number {
        return (
            this.bus.revision({ topic: "scores", modelId }) +
            this.bus.revision({ topic: "config", modelId })
        );
    }

    /**
     * Re-read when a recompute or config change lands for the model on screen. This is what makes
     * Recompute in Model Builder show up here with no manual step.
     *
     * Reading `busRevision` is what subscribes; the number's value is meaningless, only its changing.
     * The `undefined` guard suppresses the first sighting of a model so this never duplicates
     * `hydrate()` / `loadModel()`. Switching back to a model that changed while you were away DOES
     * refresh, which is the point — at worst that overlaps the rail's own `loadModel` and costs one
     * redundant set of read-only queries.
     */
    private readonly watchInvalidations = effect(() => {
        const id = this.current.modelId();
        if (!id) return;
        const revision = this.busRevision(id);
        const seen = this.seenRevision.get(id);
        this.seenRevision.set(id, revision);
        if (seen === undefined || seen === revision) return;
        void this.refresh();
    });

    public async GetResourceDisplayName(_data: ResourceData): Promise<string> { return "Engagement Manager"; }
    public async GetResourceIconClass(_data: ResourceData): Promise<string> { return "fa-solid fa-chart-line"; }

    public override ngOnInit(): void {
        super.ngOnInit();
        void this.hydrate();
    }

    private async hydrate(): Promise<void> {
        try {
            const id = this.current.modelId();
            if (id) await this.loadModel(id);
        } finally {
            this.loaded.set(true);
            this.NotifyLoadComplete();
        }
    }

    /** The rail picked a model — load its triage view. */
    public async onSelect(id: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await this.loadModel(id);
    }

    /** Load the band summary + first page of the triage list (lowest scores first) for a model. */
    private async loadModel(id: string): Promise<void> {
        // Baseline the bus BEFORE any await, so the invalidation effect doesn't treat this load's own
        // model as a pending change and re-read on top of it.
        this.seenRevision.set(id, this.busRevision(id));
        const model = await this.modelService.get(id);
        this.modelName.set(model?.Name ?? "—");
        this.page.set(0);
        this.selectedBand.set(null);
        this.nameQuery.set("");
        this.minScore.set(null);
        this.maxScore.set(null);
        this.sortDir.set("asc");
        this.suggestions.set([]);
        this.pinnedAnchorId.set(null);
        this.anchorEntityId.set(model?.AnchorEntityID ?? null);
        this.currentVersionNumber.set(await this.scoreRead.versionNumberFor(model?.CurrentVersionID ?? null));
        this.showMovers.set(false);
        const [dist, rubric, movers] = await Promise.all([
            this.scoreRead.distributionForModel(id),
            this.factorService.rubricForModel(id),
            this.scoreRead.moversForModel(id),
        ]);
        this.tiles.set(dist.slices);
        this.rubricNames.set(rubric.map((r) => r.name));
        this.movers.set(movers);
        await this.loadMembers();
    }

    /**
     * Re-read everything this surface shows for the current model, KEEPING the operator's place
     * (band tile, score range, name search, sort, page).
     *
     * Why this exists: a Recompute runs in Model Builder and writes new Scores behind this
     * surface's back. Resource tabs stay mounted, so ngOnInit never fires again and the triage
     * list happily shows pre-recompute numbers until the browser is reloaded. This is the
     * operator's pull. (`loadModel` is the wrong tool — it resets every filter, which throws
     * away the cohort they were working.)
     *
     * The selected band is RE-POINTED at the fresh slice with the same bandId rather than kept:
     * its member count just changed, and the tile renders from the held object.
     */
    public async refresh(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.current.modelId();
        if (!id || this.refreshing()) return;
        this.refreshing.set(true);
        this.error.set(null);
        try {
            const model = await this.modelService.get(id);
            this.modelName.set(model?.Name ?? "—");
            this.anchorEntityId.set(model?.AnchorEntityID ?? null);
            this.currentVersionNumber.set(await this.scoreRead.versionNumberFor(model?.CurrentVersionID ?? null));

            const [dist, rubric, movers] = await Promise.all([
                this.scoreRead.distributionForModel(id),
                this.factorService.rubricForModel(id),
                this.scoreRead.moversForModel(id),
            ]);
            this.tiles.set(dist.slices);
            this.rubricNames.set(rubric.map((r) => r.name));
            this.movers.set(movers);

            const band = this.selectedBand();
            if (band) this.selectedBand.set(dist.slices.find((s) => s.bandId === band.bandId) ?? null);

            await this.loadMembers();
        } catch {
            this.error.set("Couldn't refresh. Please try again.");
        } finally {
            this.refreshing.set(false);
        }
    }

    /** Show/hide the "movers since last run" panel. */
    public toggleMovers(): void { this.showMovers.update((v) => !v); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** (Re)load the current page of the triage list under the active band filter, then open the
     *  top row's drawer so the surface always lands on something useful. */
    private async loadMembers(): Promise<void> {
        const id = this.current.modelId();
        if (!id) { this.members.set([]); this.total.set(0); this.selected.set(null); this.contributions.set([]); return; }
        const band = this.selectedBand();
        this.loadingMembers.set(true);
        this.error.set(null);
        try {
            const { members, total } = await this.scoreRead.membersForModel(id, {
                page: this.page(),
                pageSize: SonarEngagementManagerResourceComponent.PAGE_SIZE,
                bandId: band ? band.bandId : undefined,
                minScore: this.minScore(),
                maxScore: this.maxScore(),
                nameQuery: this.nameQuery(),
                anchorEntityId: this.anchorEntityId() ?? undefined,
                anchorRecordId: this.pinnedAnchorId() ?? undefined,
                sortDir: this.sortDir(),
            });
            this.members.set(members);
            this.total.set(total);
            if (members.length > 0) await this.select(members[0]);
            else { this.selected.set(null); this.contributions.set([]); }
        } catch {
            this.error.set("Couldn't load members. Please retry.");
            this.members.set([]); this.total.set(0); this.selected.set(null); this.contributions.set([]);
        } finally {
            this.loadingMembers.set(false);
        }
    }

    /** Retry after an error — reload the current page. */
    public async retry(): Promise<void> { await this.loadMembers(); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /**
     * Export the current filtered cohort to CSV — ALL matching rows (every page, not just the visible
     * 50), respecting the active band tile / score range / name filters. One row per member with
     * score/band/delta/trend, one column per rubric signal (its 0–1 strength), plus a "why" column for
     * any signal that recorded an explanation (e.g. an LLM factor's reason). Reuses the loaded rubric;
     * batches the contribution lookup (no per-member query).
     */
    public async exportCohort(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.current.modelId();
        if (!id || this.exporting()) return;
        this.exporting.set(true);
        this.error.set(null);
        try {
            const band = this.selectedBand();
            const members = await this.scoreRead.allMembersForModel(id, {
                bandId: band ? band.bandId : undefined,
                minScore: this.minScore(),
                maxScore: this.maxScore(),
                nameQuery: this.nameQuery(),
                anchorEntityId: this.anchorEntityId() ?? undefined,
                anchorRecordId: this.pinnedAnchorId() ?? undefined,
                sortDir: this.sortDir(),
            });
            if (members.length === 0) return;
            const byScore = await this.scoreRead.contributionsForScores(members.map((m) => m.scoreId));
            const csv = this.buildCohortCsv(members, byScore);
            downloadCsv(`${this.slug(this.modelName())}-cohort-${new Date().toISOString().slice(0, 10)}.csv`, csv);
        } catch {
            this.error.set("Couldn't export the cohort. Please retry.");
        } finally {
            this.exporting.set(false);
        }
    }

    /**
     * Pivot members + their contributions into the cohort CSV. Factor columns come from the model
     * rubric (stable order; a signal a member lacks shows blank). A "<signal> — why" column is added
     * only for signals that recorded at least one explanation across the cohort, so non-LLM factors
     * don't pad the file with empty columns.
     */
    private buildCohortCsv(members: ScoredMember[], byScore: Map<string, ScoreContribution[]>): string {
        const factors = this.rubricNames();
        const withWhy = new Set<string>();
        for (const list of byScore.values()) {
            for (const c of list) if (c.explanation) withWhy.add(c.label);
        }

        const headers = ["Member", "Member ID", "Score", "Band", "Delta", "Trend", "Scored At"];
        for (const f of factors) {
            headers.push(f);
            if (withWhy.has(f)) headers.push(`${f} — why`);
        }

        const rows = members.map((m) => {
            const byFactor = new Map((byScore.get(m.scoreId) ?? []).map((c) => [c.label, c]));
            const cells: (string | number | null)[] = [
                m.name,
                m.anchorRecordId,
                m.normalizedScore,
                m.bandLabel,
                m.delta ?? "",
                m.trendDirection ?? "",
                m.computedAt ? m.computedAt.toISOString().slice(0, 10) : "",
            ];
            for (const f of factors) {
                const c = byFactor.get(f);
                cells.push(c ? c.normalizedValue : "");
                if (withWhy.has(f)) cells.push(c?.explanation ?? "");
            }
            return cells;
        });
        return toCsv(headers, rows);
    }

    /** Filesystem-safe slug for the export filename (e.g. "Demo Engagement" → "demo-engagement"). */
    private slug(s: string): string {
        return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "model";
    }

    /** Click a band tile to filter the triage list to it; click the active one again to clear. */
    public async filterByBand(slice: BandSlice): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const cur = this.selectedBand();
        this.selectedBand.set(cur && cur.bandId === slice.bandId ? null : slice);
        this.page.set(0);
        await this.loadMembers();
    }

    public async nextPage(): Promise<void> { if (this.hasNext()) { this.page.update((p) => p + 1); await this.loadMembers(); } }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public async prevPage(): Promise<void> { if (this.hasPrev()) { this.page.update((p) => p - 1); await this.loadMembers(); } }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Search text changed — update the query + un-pin any picked member (reload is deferred to the
     *  debounced `search` event from the field). */
    public onSearchValue(value: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.nameQuery.set(value);
        this.pinnedAnchorId.set(null);
    }

    /** Score range changed — apply both bounds, reset to page 0, reload. */
    public async onScoreRange(range: SonarRange): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.minScore.set(range.min);
        this.maxScore.set(range.max);
        this.page.set(0);
        await this.loadMembers();
    }

    /** Sort direction toggled — reset to page 0, reload. */
    public async onSortChange(dir: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.sortDir.set(dir === "desc" ? "desc" : "asc");
        this.page.set(0);
        await this.loadMembers();
    }

    /** Flip the score sort from the Score column header (replaces the standalone sort toggle,
     *  so the filter bar stays a single line). asc = worst (lowest) first. */
    public async toggleScoreSort(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await this.onSortChange(this.sortDir() === "asc" ? "desc" : "asc");
    }

    /** Debounced search query from the FilterBar — reload the page and refresh typeahead suggestions. */
    public async onFilterSearch(query: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.page.set(0);
        await this.loadMembers();
        await this.refreshSuggestions(query);
    }

    /** Fetch rich typeahead suggestions for the current query (needs ≥2 chars + a known anchor). */
    private async refreshSuggestions(value: string): Promise<void> {
        const id = this.anchorEntityId();
        const modelId = this.current.modelId();
        if (!id || !modelId || value.trim().length < 2) { this.suggestions.set([]); return; }
        this.suggestions.set(await this.scoreRead.suggestMembers(modelId, id, value.trim()));
    }

    /** A suggestion was picked in the FilterBar — pin to that EXACT member (by ID), then reload. */
    public async onFilterPick(item: unknown): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const s = item as MemberSuggestion;
        this.nameQuery.set(s.name);
        this.pinnedAnchorId.set(s.anchorRecordId);
        this.suggestions.set([]);
        this.page.set(0);
        await this.loadMembers();
    }

    /** Open a member in the explainability drawer — fetch the contribution breakdown + score history. */
    public async select(m: ScoredMember): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.selected.set(m);
        this.loadingDrawer.set(true);
        this.history.set([]);
        const modelId = this.current.modelId();
        try {
            const [contributions, history] = await Promise.all([
                this.scoreRead.contributionsForScore(m.scoreId),
                modelId ? this.scoreRead.historyForMember(modelId, m.anchorRecordId) : Promise.resolve([]),
            ]);
            this.contributions.set(contributions);
            this.history.set(history);
        } finally {
            this.loadingDrawer.set(false);
        }
    }

    /** Open the selected scored record — whatever the model's anchor entity is — in Explorer. */
    public openSelectedRecord(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const sel = this.selected();
        const entity = this.anchorEntity();
        if (!sel || !entity || !this.canOpenRecord()) return;
        const key = CompositeKey.FromKeyValuePair(entity.PrimaryKeys[0].Name, sel.anchorRecordId);
        this.navigation.OpenEntityRecord(entity.Name, key);
    }

    /** Initials for a member's avatar. */
    public initials(name: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "—";
    }

    /** Arrow glyph for a trend direction (↑ rising score, ↓ falling, → flat). */
    public trendArrow(dir: TrendDirection | null): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return dir === "Up" ? "↑" : dir === "Down" ? "↓" : "→";
    }

    /** Color tone for a trend: a rising engagement score is good (pos), a falling one bad (neg). */
    public trendTone(dir: TrendDirection | null): "pos" | "neg" | "flat" {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return dir === "Up" ? "pos" : dir === "Down" ? "neg" : "flat";
    }

    /** Signed delta label, e.g. "+4" / "−6" (null delta → empty). */
    public deltaLabel(delta: number | null): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (delta == null || delta === 0) return "";
        return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
    }

    /**
     * Build an SVG sparkline from a member's score history. Maps each snapshot to a point in a
     * 120×28 viewBox (newest on the right), scaling Y to the series' own min/max so small moves
     * are visible. Returns null when there's < 2 points (nothing to draw a line through yet).
     */
    private buildSpark(points: ScoreHistoryPoint[]): { line: string; area: string; lastX: number; lastY: number } | null {
        if (points.length < 2) return null;
        const W = 120, H = 28, pad = 3;
        const scores = points.map((p) => p.normalizedScore);
        const min = Math.min(...scores), max = Math.max(...scores);
        const span = max - min || 1;
        const x = (i: number): number => pad + (i / (points.length - 1)) * (W - 2 * pad);
        const y = (v: number): number => H - pad - ((v - min) / span) * (H - 2 * pad);
        const coords = points.map((p, i) => ({ x: x(i), y: y(p.normalizedScore) }));
        const line = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
        const last = coords[coords.length - 1];
        const area = `${line} L${last.x.toFixed(1)},${H - pad} L${coords[0].x.toFixed(1)},${H - pad} Z`;
        return { line, area, lastX: last.x, lastY: last.y };
    }
}
