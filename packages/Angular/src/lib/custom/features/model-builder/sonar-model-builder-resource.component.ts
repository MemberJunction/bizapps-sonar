import { Component, ElementRef, HostListener, ViewChild, computed, inject, signal } from "@angular/core";
import { RegisterClass } from "@memberjunction/global";
import { BaseResourceComponent } from "@memberjunction/ng-shared";
import { ResourceData } from "@memberjunction/core-entities";
import { Metadata, RunView, CompositeFilterDescriptor, IsCompositeFilter } from "@memberjunction/core";
import { FilterFieldInfo, CreateEmptyFilter } from "@memberjunction/ng-filter-builder";
import { mjBizAppsSonarScoreModelEntity, SonarEngineBase } from "@mj-biz-apps/sonar-entities";
import { ScoreModelService } from "../../core/services/score-model.service";
import { FactorService, RubricRow, EditFactorVM } from "../../core/services/factor.service";
import { ScoreBandService } from "../../core/services/score-band.service";
import { SonarEngineService } from "../../core/services/sonar-engine.service";
import { CurrentModelService } from "../../core/services/current-model.service";
import { SonarDataBusService } from "../../core/services/sonar-data-bus.service";
import { pathCountsFromAnchor, candidatePaths, toRelationshipPath, describePath } from "../../core/entity-graph";
import { IsBusinessEntity } from "../../core/entity-scope";
import { ToastService } from "../../core/services/toast.service";
import { bandKey, bandKeyFromSeverity, BandKey } from "../../core/services/score-read.service";
import { TabConfig } from "@memberjunction/ng-ui-components";
import { resolveAnchorName } from "../../core/services/anchor-name.util";
import { sqlString } from "../../core/services/sql.util";
import { SonarModelSidebarComponent } from "../../shared/model-sidebar/sonar-model-sidebar.component";
import { FactorSource, FactorWindow } from "./builders/factor-builder/sonar-factor-builder.component";

/** SQL types treated as numeric when mapping anchor columns to filter fields. */
const NUMERIC_TYPES = new Set(["int", "bigint", "smallint", "tinyint", "decimal", "numeric", "money", "smallmoney", "float", "real"]);

/** Filter operators that need no value (so a condition using them is complete on its own). */
const NULL_FILTER_OPERATORS = new Set(["isnull", "isnotnull", "isempty", "isnotempty"]);


/** A rendered wire connecting a data source to a factor input socket in the patch bay overlay. */
interface WireSegment {
    factorId: string;
    modelFactorId: string;
    sourceEntityId: string;
    x1: number; y1: number;
    x2: number; y2: number;
    midX: number; midY: number;
}

/** A related entity wired into the model (maps to Model Related Entities). `id` is the ModelRelatedEntity ID (for removal); `relatedEntityID` is the underlying entity (for factor lineage). */
interface RelatedEntity { id: string; relatedEntityID: string; alias: string; label: string; source: string; }
/** An entity option for the "map another entity" picker. `ambiguous` = reachable by ≥2 FK routes,
 *  so adding it prompts the user to choose a path (a tie). `isAnchor` = the anchor itself: a legit
 *  zero-hop source (factors on the anchor's own fields — tenure, last login), shown apart from the
 *  related entities so it never reads like just another hop. */
interface EntityOption { id: string; name: string; ambiguous: boolean; isAnchor: boolean; }
/** One bar in the live band distribution preview. */
interface BandSlice { label: string; pct: number; band: BandKey; }
/** One line in the sample member's "why this score" breakdown. */
interface Contribution { label: string; value: number; explanation: string | null; }
/** The previewed sample member (from the engine, not sample data). */
interface SampleMember { name: string; score: number; band: BandKey; bandLabel: string; }
/** An editable band row (the model's band set, loaded for in-context range editing). */
interface BandEditVM { id: string; label: string; min: number; max: number; key: BandKey; }

/**
 * Model Builder — the authoring surface: pick/active model, see the related entities wired
 * in, tune the rubric (factors + weights), and watch a live band distribution + sample
 * member preview. Reached via the nav item whose DriverClass = 'SonarModelBuilderResource'.
 *
 * Models, data sources, rubric, anchor + population are LIVE (read via the services / RunView).
 * The right-rail band distribution + sample-member preview are still indicative samples — they
 * need the server-side engine compute Action (RecomputeOrchestrator runs raw SQL and cannot run
 * in the browser); those seams are marked `TODO wire:`. Simulate is inert for the same reason;
 * Publish snapshots via the ScoreModelEntityServer hook (wired through the publish builder).
 */
@RegisterClass(BaseResourceComponent, "SonarModelBuilderResource")
@Component({
    standalone: false,
    selector: "sonar-model-builder-resource",
    templateUrl: "./sonar-model-builder-resource.component.html",
    styleUrls: ["../../shared/styles/sonar-shell.css", "./sonar-model-builder-resource.component.css"],
})
export class SonarModelBuilderResourceComponent extends BaseResourceComponent {
    /** Which view is showing: the rubric (default) or one of the hosted builders. The
     *  builders are opened by the model's own actions (+ Add factor / Edit bands / Publish)
     *  and emit `close` to return here — keeps the builders inside the model workflow. */
    public readonly activeView = signal<"rubric" | "factor" | "publish" | "newModel">("rubric");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Which deck tab is active. Sources/population are top-level tabs, not a nested sub-tab bar. */
    public readonly activeTab = signal<"factors" | "sources" | "population" | "bands" | "versions">("factors");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly modelBuilderTabs: TabConfig[] = [  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        { key: "factors", label: "Factors", icon: "fa-solid fa-wave-square" },
        { key: "sources", label: "Data Sources", icon: "fa-solid fa-table" },
        { key: "population", label: "Population", icon: "fa-solid fa-users" },
        { key: "bands", label: "Score Bands", icon: "fa-solid fa-chart-pie" },
        { key: "versions", label: "Versions", icon: "fa-solid fa-clock-rotate-left" },
    ];
    /** The optional "who gets scored?" filter is collapsed by default to reduce friction —
     *  most models score everyone, so we don't make every author confront a rule builder. */
    public readonly scopeOpen = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Tracks whether the collapsible settings accordion at the bottom is expanded. */
    public readonly settingsOpen = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Tracks whether we score the entire population (no population filter applied). */
    public readonly scoreEveryone = signal(true);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /**
     * True when the saved population filter holds a related-record condition ("People that have a
     * Member Profile") — authored as config, which the visual filter builder can't represent. The
     * builder is then shown read-only so an edit can't silently drop the condition.
     */
    public readonly populationHasRelatedCondition = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    private readonly modelService = inject(ScoreModelService);
    private readonly factorService = inject(FactorService);
    private readonly bandService = inject(ScoreBandService);
    private readonly engine = inject(SonarEngineService);
    public readonly current = inject(CurrentModelService);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private readonly toast = inject(ToastService);
    private readonly bus = inject(SonarDataBusService);
    private readonly hostRef = inject(ElementRef);

    /** The shared model rail — refreshed after a model is created/published. */
    @ViewChild("sidebar") private sidebar?: SonarModelSidebarComponent;
    @ViewChild("deckRef") private deckRef?: ElementRef<HTMLElement>;

    // --- header context (resolved from the selected model) ---
    public readonly anchorName = signal("—");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Real count of anchor records in scope, or null while loading / unknown. */
    public readonly population = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly versionLabel = signal("Draft — unpublished changes");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- selection (the rail/sidebar drives this; mirrors the shared current model) ---
    public readonly selectedModelId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The full selected model entity (for BandSetID / AnchorEntityID the builders need). */
    public readonly selectedModel = signal<mjBizAppsSonarScoreModelEntity | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- related entities wired into the model (real Model Related Entities) ---
    public readonly relatedEntities = signal<RelatedEntity[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Same data sources shaped for the factor builder's "records in …" picker. */
    public readonly factorSources = signal<FactorSource[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** "Map another entity" picker state: open flag + the entity being added. */
    public readonly addingSource = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly newSourceId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Saving flag for add/remove data-source operations. */
    public readonly sourceBusy = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** When adding an entity reachable several FK ways, the path is resolved HERE (structured pick)
     *  before the source is wired — not deferred to a free-text blob. Null = no pending tie. */
    public readonly pendingSourceTie = signal<{ entityId: string; entityName: string; options: { label: string; relationshipPath: string }[] } | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Entities the user can map in: business entities (not `__mj*`) the engine can actually score
     *  against this anchor — reachable by a single FK path (direct or auto-resolved multi-hop) — and
     *  not already wired. One BFS builds the reachable set; we membership-test the rest. */
    public readonly availableEntities = computed<EntityOption[]>(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const wired = new Set(this.factorSources().map((s) => s.relatedEntityID));
        const anchorId = this.selectedModel()?.AnchorEntityID ?? null;
        const business = new Metadata().Entities.filter((e) => IsBusinessEntity(e));
        // Include every entity the engine can reach by ≥1 FK route. count===1 → auto-resolves;
        // count>1 → ambiguous (flagged), so adding it opens the tie chooser instead of failing.
        // The anchor seeds the BFS at count 1, so it survives the filter — kept on purpose (zero-hop
        // factors on its own fields) but tagged isAnchor so it's never mistaken for a related hop.
        const counts = anchorId ? pathCountsFromAnchor(business, anchorId) : null;
        const opts = business
            .filter((e) => !wired.has(e.ID) && (!counts || (counts.get(e.ID) ?? 0) >= 1))
            .map((e) => ({
                id: e.ID,
                name: e.Name,
                ambiguous: e.ID !== anchorId && (counts?.get(e.ID) ?? 1) > 1,
                isAnchor: e.ID === anchorId,
            }))
            // Pin the anchor first; everything else alphabetical.
            .sort((a, b) => (a.isAnchor === b.isAnchor ? a.name.localeCompare(b.name) : a.isAnchor ? -1 : 1));
        return opts;
    });

    /** Seeded Time Windows for the factor builder's "over …" picker. */
    public readonly timeWindows = signal<FactorWindow[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Add-source search query (only the matches are shown — we never dump all reachable entities). */
    public readonly sourceQuery = signal("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Mappable entities matching the query, capped — drag a result onto the canvas (or click). */
    public readonly filteredAvailable = computed<EntityOption[]>(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const q = this.sourceQuery().trim().toLowerCase();
        const all = this.availableEntities();
        return (q ? all.filter((e) => e.name.toLowerCase().includes(q)) : all).slice(0, 10);
    });
    /** Open the add-source search (behind the "+ Add source" button — nothing exposed until asked). */
    public openAddSource(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.sourceQuery.set("");
        this.addingSource.set(true);
        queueMicrotask(() => {
            const el = this.hostRef.nativeElement.querySelector?.(".sonar-srcsearch__input") as HTMLInputElement | null;
            el?.focus();
        });
    }
    public closeAddSource(): void { this.addingSource.set(false); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- rubric: the model's real Model Factors joined to their Factors ---
    public readonly rubric = signal<RubricRow[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Number of bands in the model's band set (for the publish gate). */
    public readonly bandCount = signal(0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- right rail preview (LIVE via "Sonar: Preview Model" Action on Simulate) ---
    public readonly bandDist = signal<BandSlice[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly sampleMember = signal<SampleMember | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly contributions = signal<Contribution[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Total anchors scored in the last preview (donut center). */
    public readonly previewTotal = signal(0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** True once a preview has run; gates the "run a preview" hint vs. results. */
    public readonly previewed = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly simulating = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly previewError = signal("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- in-context band editing (click a band row → anchored popover with inline range) ---
    /** The model's band rows (loaded from its band set) for in-context range tweaking. */
    public readonly bands = signal<BandEditVM[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Which band's popover is open (by band key), or null. */
    public readonly editingBandKey = signal<BandKey | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Draft range bound to the popover inputs. */
    public readonly bandDraftLabel = signal("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly bandDraftMin = signal(0);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly bandDraftMax = signal(100);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly bandSaving = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** True while the "+ Add band" inline form is open. */
    public readonly addingBand = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- graph drag-to-map: drag an available entity onto the canvas to wire it as a source ---
    /** Highlights the graph drop zone while an entity chip is being dragged over it. */
    public readonly graphDropActive = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // --- optimistic sample scoring: each factor's normalized value (0–1) from the last server
    //     preview, so the sample score can recompute instantly client-side as weights change. ---
    private sampleNorms = new Map<string, number>();

    // --- drag-and-drop rubric reorder ---
    public readonly dragIndex = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly dragOverIndex = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Debounce handle for silently persisting a reorder after the drag settles. */
    private reorderTimer: ReturnType<typeof setTimeout> | null = null;

    // --- recompute (persist scores) — only for a published model ---
    // Run state is keyed BY MODEL ID, not a single global flag: a recompute is a minutes-long
    // server run, and the user can freely switch models while one is in flight. A per-model map
    // means switching away from a running model — then back — reconnects to its live progress
    // instead of showing a stale/blank button. Presence in the map == that model is recomputing.
    private readonly recomputeRuns = signal<Map<string, { processed: number; total: number }>>(new Map());
    /** True when the CURRENTLY-SELECTED model has a recompute in flight. */
    public readonly recomputing = computed(() => this.recomputeRuns().has(this.selectedModelId() ?? ""));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Button label: the selected model's live "Scored N of M", else a plain state. */
    public readonly recomputeLabel = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const p = this.recomputeRuns().get(this.selectedModelId() ?? "");
        if (!p) return "Recompute";
        return p.total ? `Scored ${p.processed} of ${p.total}…` : "Recomputing…";
    });

    /** Immutably set/clear a model's run entry so the Map signal fires change detection. */
    private setRecomputeRun(modelId: string, progress: { processed: number; total: number } | null): void {
        const next = new Map(this.recomputeRuns());
        if (progress) next.set(modelId, progress);
        else next.delete(modelId);
        this.recomputeRuns.set(next);
    }

    /** Band distribution as donut arc segments (SVG stroke-dasharray on a circumference-100 ring). */
    public readonly donutSegments = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        let acc = 0;
        return this.bandDist().map((b) => {
            const seg = { band: b.band, label: b.label, pct: b.pct, dash: `${b.pct} ${100 - b.pct}`, offset: -acc };
            acc += b.pct;
            return seg;
        });
    });

    /** Pixel height of one node row in the data-source graph (anchor ↔ entity wires align to this). */
    private static readonly GRAPH_ROW_H = 58;

    /** Geometry for the visual data-source mapper: the anchor node connects to each wired entity
     *  with a curved SVG wire. Node `y` (and the SVG height) are in the same px space as the node
     *  column, so the wires land on each node's vertical center. Drawn in a 0..100 × 0..H viewBox
     *  (preserveAspectRatio:none) — x is fixed (anchor edge → node edge), y carries the layout. */
    public readonly dataGraph = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const sources = this.factorSources();
        const rowH = SonarModelBuilderResourceComponent.GRAPH_ROW_H;
        const height = Math.max(rowH, sources.length * rowH);
        const anchorY = height / 2;
        const wires = sources.map((s, i) => {
            const y = (i + 0.5) * rowH;
            return { id: s.id, d: `M0,${anchorY.toFixed(1)} C55,${anchorY.toFixed(1)} 45,${y.toFixed(1)} 100,${y.toFixed(1)}` };
        });
        return { height, wires, nodes: sources };
    });

    // --- population filter -----------------------------------------------------------------
    // The de-Kendo'd <mj-filter-builder> authors ScoreModel.PopulationFilter — "which anchor
    // records this model scores" — as a CompositeFilterDescriptor (MJ's standard {logic,
    // filters[]} JSON). Fields are the anchor entity's real columns (built on model load); the
    // filter is persisted to the model and applied by the engine when it resolves the population
    // (RecomputeOrchestrator.compilePopulationFilter).

    /** Anchor records in the whole entity, when a filter narrows the scope — so the header can read
     *  "66 of 2,000 in population". Null when unfiltered (then `population()` IS the total). */
    public readonly populationTotal = signal<number | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** True when this model scores a filtered subset rather than the whole anchor entity. Comes from
     *  the engine's own count, not from the toggle, so it reflects what is actually PERSISTED. */
    public readonly populationIsFiltered = computed(() => this.populationTotal() !== null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Fields the user can filter the anchor population on — the anchor entity's real columns
     *  (rebuilt in loadModelContext from the selected model's anchor). */
    public populationFilterFields: FilterFieldInfo[] = [];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /**
     * SEED for <mj-filter-builder>'s `[filter]` input — one-way only.
     *
     * Deliberately NOT reassigned from `onPopulationFilterChange`. The builder deep-clones this input
     * on every `ngOnChanges`, so writing the child's just-emitted tree straight back re-entered the
     * child mid-change-detection. That threw `NG0100: ExpressionChangedAfterItHasBeenCheckedError`
     * (the header's condition-count conditional flipped inside one pass), Angular aborted the pass,
     * and the row `mj-filter-group.ngOnInit` had auto-added never rendered — leaving the panel
     * claiming "No filters applied" with an "Add your first condition" empty state while its
     * expression badge read 1, and no condition row to edit. The child owns its own working copy;
     * this only gets written when we genuinely need to RESET it (model load, or clearing to Everyone).
     */
    public populationFilter: CompositeFilterDescriptor = CreateEmptyFilter();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** The tree the user has actually authored (mirrors the builder's own state). Read this, never
     *  `populationFilter`, when you want "what's on screen right now". */
    private authoredPopulationFilter: CompositeFilterDescriptor = CreateEmptyFilter();

    /** True when the on-screen filter has a condition that isn't usable yet (no value, or a cleared
     *  number box). Drives the inline "not saved yet" hint — without it, switching a rule's field
     *  silently leaves the PREVIOUS filter persisted while the screen shows the new one. */
    public readonly populationIncomplete = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** What's actually persisted on the model right now. The in-memory entity can't be trusted for
     *  this: setPopulationFilter saves through its own freshly-loaded entity instance, so
     *  `selectedModel().PopulationFilter` goes stale the moment we write. */
    private persistedPopulationFilter: string | null = null;

    /**
     * Debounce window for population-filter saves.
     *
     * The builder emits on EVERY keystroke and the old handler awaited a full load-modify-save per
     * emit, so typing `gmail.com` fired nine independent read-modify-write round trips with no
     * ordering guarantee. Observed result: the UI showed `gmail.com` while the row held `gmail.co` —
     * the second-to-last keystroke landed last. 500ms is long enough for a burst to settle into one
     * write, short enough that a normal pause feels saved.
     */
    private static readonly POPULATION_SAVE_DEBOUNCE_MS = 500;
    private populationSaveTimer: ReturnType<typeof setTimeout> | null = null;
    /** The debounced write waiting to fire, kept so a model switch / tab change can flush it. */
    private pendingPopulationSave: { modelId: string; json: string | null } | null = null;
    /**
     * Tail of the save chain. Debouncing alone doesn't make concurrency impossible — a settled write
     * can still overlap a rapid Everyone/Filtered toggle — and each write is a load-modify-save, so
     * two in flight interleave. Every write appends here instead of racing.
     */
    private populationSaveChain: Promise<void> = Promise.resolve();

    /**
     * The builder authored a change. Records it locally and schedules ONE debounced, serialized write.
     *
     * Three outcomes, and the third is the subtle one:
     *  - no conditions      → persist null (score the whole anchor entity)
     *  - complete           → persist the tree
     *  - incomplete         → persist NOTHING, and flag it. A half-typed condition would compile to a
     *                         misleading WHERE, and an empty number box reaches us as NaN, which
     *                         `JSON.stringify` writes as `null` — the engine then throws
     *                         "operator 'eq' on 'X' requires a value" and the model can't recompute
     *                         at all until someone repairs the filter.
     */
    public onPopulationFilterChange(filter: CompositeFilterDescriptor): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.authoredPopulationFilter = filter;
        const model = this.selectedModel();
        if (!model || this.isPublished() || this.populationHasRelatedCondition()) return;

        if (filter.filters.length === 0) {
            this.populationIncomplete.set(false);
            this.queuePopulationSave(model.ID, null);
            return;
        }
        if (!this.isFilterComplete(filter)) {
            // Mid-edit. Keep it on screen, leave the stored filter alone, but SAY so — otherwise the
            // screen and the scored population silently disagree.
            this.populationIncomplete.set(true);
            return;
        }
        this.populationIncomplete.set(false);
        this.queuePopulationSave(model.ID, JSON.stringify(filter));
    }

    /** Collapse a burst of edits into one write. Replaces any still-pending write for this model. */
    private queuePopulationSave(modelId: string, json: string | null): void {
        this.pendingPopulationSave = { modelId, json };
        if (this.populationSaveTimer) clearTimeout(this.populationSaveTimer);
        this.populationSaveTimer = setTimeout(
            () => this.firePendingPopulationSave(),
            SonarModelBuilderResourceComponent.POPULATION_SAVE_DEBOUNCE_MS,
        );
    }

    /** Move the pending write onto the serialized chain. */
    private firePendingPopulationSave(): void {
        if (this.populationSaveTimer) {
            clearTimeout(this.populationSaveTimer);
            this.populationSaveTimer = null;
        }
        const pending = this.pendingPopulationSave;
        if (!pending) return;
        this.pendingPopulationSave = null;
        this.populationSaveChain = this.populationSaveChain.then(() =>
            this.writePopulationFilter(pending.modelId, pending.json),
        );
    }

    /**
     * Flush any debounced write and wait for the chain to drain. MUST be awaited before anything that
     * leaves this filter behind — a model switch, publishing, or a recompute — or the last 500ms of
     * the user's edit is silently dropped.
     */
    private async flushPopulationSave(): Promise<void> {
        this.firePendingPopulationSave();
        await this.populationSaveChain;
    }

    /** The single place a population filter is written. Reports failure instead of swallowing it —
     *  the old code discarded setPopulationFilter's boolean, so a publish-lock rejection or a
     *  permissions failure looked exactly like success. */
    private async writePopulationFilter(modelId: string, json: string | null): Promise<void> {
        if (!(await this.modelService.setPopulationFilter(modelId, json))) {
            this.toast.error("Couldn't save the population filter — your change isn't stored. Check that the model is a draft, then try again.");
            return;
        }
        this.persistedPopulationFilter = json;
        this.bus.publish({ topic: "config", modelId });
        // The scope just changed — re-ask the engine how many records are actually in it.
        await this.refreshPopulationCount(modelId);
    }

    /**
     * Ask the engine for the model's real scored scope and put it in the header.
     *
     * Goes through the "Sonar: Count Population" Action because the population filter is compiled to
     * SQL server-side (RecomputeOrchestrator.compilePopulationFilter); counting it in the browser would
     * duplicate that compiler. Two `count_only` reads, so this is cheap enough to run on every save.
     *
     * On failure the counts are cleared rather than left stale — a wrong number here is what caused
     * the original complaint (a flat "2,000 in population" for a model scoping 66).
     */
    private async refreshPopulationCount(modelId: string): Promise<void> {
        const count = await this.engine.countPopulation(modelId);
        if (count.errors.length > 0) {
            this.population.set(null);
            this.populationTotal.set(null);
            return;
        }
        this.population.set(count.scoped);
        this.populationTotal.set(count.filtered ? count.total : null);
    }

    /** Event handler for selecting a data source from the combobox to instantly map it. */
    public async onAddSourceSelect(entityId: string | null): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!entityId) return;
        this.newSourceId.set(entityId);
        await this.addSource();
    }

    /**
     * Segmented population toggle: Everyone (clear the filter) vs Filtered subset (author one).
     *
     * Switching TO "Filtered subset" no longer wipes the tree. It used to unconditionally reset to an
     * empty filter, so landing on a model that already had a saved filter and touching this toggle
     * blanked the builder while the row kept the old filter — screen and scored population silently
     * disagreeing again.
     */
    public async setScoreEveryone(on: boolean): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.scoreEveryone.set(on);
        if (!on) return; // keep whatever is authored/persisted; the builder takes over
        this.populationIncomplete.set(false);
        this.populationFilter = CreateEmptyFilter(); // reset the child: this IS a genuine clear
        this.authoredPopulationFilter = this.populationFilter;
        const model = this.selectedModel();
        if (!model) return;
        this.queuePopulationSave(model.ID, null);
        await this.flushPopulationSave(); // an explicit click deserves an immediate write
    }

    /**
     * True when every leaf is usable: a null-operator (needs no value), or a value-taking operator
     * with a real value.
     *
     * The NaN guard is load-bearing. An empty `<input type="number">` reports `valueAsNumber` as NaN,
     * which is neither undefined, null, nor "" — so it used to pass as "complete" and
     * `JSON.stringify(NaN)` persisted `"value": null`. The engine's `requireValue` then throws
     * `compileFilter: operator 'eq' on 'YearsInProfession' requires a value.`, failing the whole
     * recompute. One backspace in a number box bricked the model until the filter was repaired.
     */
    private isFilterComplete(node: CompositeFilterDescriptor): boolean {
        return node.filters.every((child) => {
            if (IsCompositeFilter(child)) return this.isFilterComplete(child);
            if (!('operator' in child)) return true;
            if (NULL_FILTER_OPERATORS.has(child.operator)) return true;
            const value = child.value;
            if (value === undefined || value === null || value === "") return false;
            return typeof value === "number" ? Number.isFinite(value) : true;
        });
    }

    /** SQL type → filter-builder field type (mirrors the factor builder's mapping). */
    private filterFieldType(sqlType: string | null): "string" | "number" | "date" | "boolean" {
        const t = (sqlType ?? "").toLowerCase();
        if (NUMERIC_TYPES.has(t)) return "number";
        if (t === "bit") return "boolean";
        if (t.includes("date") || t.includes("time")) return "date";
        return "string";
    }

    /** Presentation-only shape check: does any node name a related entity instead of a field? The
     *  engine owns what such a node MEANS (RelatedExistsDescriptor); this only decides read-only. */
    private hasRelatedCondition(node: object): boolean {
        if ("relatedEntity" in node) return true;
        const children = (node as { filters?: object[] }).filters;
        return Array.isArray(children) && children.some((c) => this.hasRelatedCondition(c));
    }

    /** Parse a persisted PopulationFilter JSON back into a filter tree (empty when absent/invalid). */
    private parsePopulationFilter(raw: string | null): CompositeFilterDescriptor {
        if (!raw) return CreateEmptyFilter();
        try {
            const parsed = JSON.parse(raw) as CompositeFilterDescriptor;
            return parsed && Array.isArray(parsed.filters) ? parsed : CreateEmptyFilter();
        } catch {
            return CreateEmptyFilter();
        }
    }

    public async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return "Model Builder";
    }
    public async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return "fa-solid fa-sliders";
    }

    public selectTab(tab: "factors" | "sources" | "population" | "bands" | "versions"): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.activeTab.set(tab);
        if (tab === "sources") {
            queueMicrotask(() => this.recomputeWires());
        }
    }

    public override ngOnInit(): void {
        super.ngOnInit();
        void this.loadTimeWindows();
        void this.hydrate();
    }

    /** Hydrate from the shared current-model selection (if any). The sidebar drives further
     *  selection and, when nothing is selected yet, picks the first model (→ selectModel). */
    private async hydrate(): Promise<void> {
        try {
            const cur = this.current.modelId();
            if (cur) await this.selectModel(cur);
        } finally {
            this.NotifyLoadComplete();
        }
    }

    /** Load the seeded Time Windows once from SonarEngineBase cache (for the factor builder's "over …" picker). */
    private async loadTimeWindows(): Promise<void> {
        await SonarEngineBase.Instance.Config(false);
        this.timeWindows.set(
            SonarEngineBase.Instance.GetTimeWindowsSorted().map((w) => ({ id: w.ID, name: w.Name })),
        );
    }

    /** A model was just created in the setup modal — refresh the rail, select it, close the modal. */
    public async onModelCreated(id: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await this.selectModel(id);
        await this.sidebar?.refresh();
        this.activeView.set("rubric");
        // A new model belongs in every surface's rail and in Portfolio's slot list.
        this.bus.publish({ topic: "models" });
    }

    /** Bands were saved — point the model at the chosen set (covers both "had none" and "switched to
     *  a different set"), then refresh + close. */
    public async onBandsSaved(bandSetId: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const model = this.selectedModel();
        if (model && model.BandSetID !== bandSetId) {
            await this.modelService.setBandSet(model.ID, bandSetId);
            await this.selectModel(model.ID);
            // Band labels/thresholds are what the dashboards render distributions in terms of.
            this.bus.publish({ topic: "config", modelId: model.ID });
        }
        // bands is a tab now — no modal to dismiss
    }

    /** Width (%) of a contribution bar, scaled to the largest absolute contribution. */
    public barWidth(value: number): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const max = Math.max(...this.contributions().map((c) => Math.abs(c.value)), 1);
        return Math.round((Math.abs(value) / max) * 100);
    }

    /** The factor being edited (null = the builder is in create mode). */
    public readonly editFactor = signal<EditFactorVM | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Open the factor builder to ADD a new signal (clears any prior edit context). */
    public openFactorCreate(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.editFactor.set(null);
        this.activeView.set("factor");
    }

    /** Open the factor builder to EDIT an existing rubric signal — pre-load its full config. */
    public async openFactorEdit(modelFactorId: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.factorBusy() || this.isPublished()) return;
        const vm = await this.factorService.loadFactorForEdit(modelFactorId);
        if (!vm) { this.toast.error("Couldn't open that signal for editing."); return; }
        this.editFactor.set(vm);
        this.activeView.set("factor");
    }

    /** Leave the factor builder without saving — clear edit context. */
    public closeFactorBuilder(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.editFactor.set(null);
        this.activeView.set("rubric");
    }

    /** A factor was created/edited — refresh the rubric + rail signal count, then return. */
    public async onFactorSaved(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (id) this.rubric.set(await this.factorService.rubricForModel(id));
        queueMicrotask(() => this.recomputeWires());
        await this.sidebar?.refresh();
        this.editFactor.set(null);
        this.activeView.set("rubric");
        // The rubric changed: signal counts and the "missing signals" explainer read from it.
        if (id) this.bus.publish({ topic: "config", modelId: id });
    }

    /** Busy flag for rubric factor removal. */
    public readonly factorBusy = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Live what-if tuning: pending weight edits (modelFactorId → 0–1) + debounce handle. */
    private readonly pendingWeights = new Map<string, number>();
    private tuneTimer: ReturnType<typeof setTimeout> | null = null;
    /** True the instant a weight changes until the re-preview lands — drives the "Recomputing…"
     *  state so tuning feels responsive even though the score itself is a (debounced) server call. */
    public readonly tuning = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** True whenever the live preview is refreshing (first compute OR a tune) — gates the busy UI. */
    public readonly recomputingPreview = computed(() => this.tuning() || this.simulating());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The data-source node the cursor is on — highlights its wire in the graph mapper. */
    public readonly hoveredSourceId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The underlying entity ID of the hovered source — lights up matching rubric rows (lineage). */
    public readonly hoveredSourceEntityId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The source entity ID currently being wired (null = not in wiring mode). */
    public readonly wiringSourceEntityId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The model-related-entity ID (r.id from relatedEntities) being wired. */
    public readonly wiringSourceId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Busy flag while a setFactorSource() call is in flight. */
    public readonly wiringBusy = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** SVG wire coordinates, recomputed after layout changes. */
    public readonly wireGeometry = signal<WireSegment[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Which wire is hovered (by factor modelFactorId), for the disconnect 'x'. */
    public readonly hoveredWireFactorId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Mobile tab: 'deck' (default) or 'sandbox'. Used at ≤960px to switch between columns. */
    public readonly mobileTab = signal<'deck' | 'sandbox'>('deck');  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Compile-flash pulse on Column 3 the instant a weight changes (proves live execution). */
    public readonly flashing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private flashTimer: ReturnType<typeof setTimeout> | null = null;

    /** Hover a data-source node → pin its wire + light the rubric rows that read from it (lineage). */
    public hoverSource(r: RelatedEntity): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.hoveredSourceId.set(r.id);
        this.hoveredSourceEntityId.set(r.relatedEntityID);
    }
    public clearHoverSource(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.hoveredSourceId.set(null);
        this.hoveredSourceEntityId.set(null);
    }

    /** Enter wiring mode: user clicked a source socket. */
    public startWiring(sourceId: string, sourceEntityId: string, ev: MouseEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.stopPropagation();
        if (this.isPublished() || this.wiringBusy()) return;
        this.wiringSourceId.set(sourceId);
        this.wiringSourceEntityId.set(sourceEntityId);
    }

    /** Cancel wiring mode (clicked outside or Escape). */
    public cancelWiring(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.wiringSourceId.set(null);
        this.wiringSourceEntityId.set(null);
    }

    /** A factor input socket was clicked while in wiring mode — connect or reconnect. */
    public async connectFactor(f: RubricRow, ev: MouseEvent): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.stopPropagation();
        const entityId = this.wiringSourceEntityId();
        if (!entityId || this.wiringBusy()) return;
        this.wiringBusy.set(true);
        try {
            const ok = await this.factorService.setFactorSource(f.factorId, entityId);
            if (ok) {
                this.rubric.set(this.rubric().map(r =>
                    r.modelFactorId === f.modelFactorId ? { ...r, sourceRelatedEntityID: entityId } : r
                ));
                this.cancelWiring();
                queueMicrotask(() => this.recomputeWires());
            } else {
                this.toast.error("Couldn't wire that source. Please try again.");
            }
        } finally {
            this.wiringBusy.set(false);
        }
    }

    /** Sever a factor's source connection. */
    public async disconnectFactor(f: RubricRow, ev: MouseEvent): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.stopPropagation();
        if (this.wiringBusy() || this.isPublished()) return;
        this.wiringBusy.set(true);
        try {
            const ok = await this.factorService.setFactorSource(f.factorId, null);
            if (ok) {
                this.rubric.set(this.rubric().map(r =>
                    r.modelFactorId === f.modelFactorId ? { ...r, sourceRelatedEntityID: null } : r
                ));
                this.hoveredWireFactorId.set(null);
                queueMicrotask(() => this.recomputeWires());
            } else {
                this.toast.error("Couldn't disconnect that source. Please try again.");
            }
        } finally {
            this.wiringBusy.set(false);
        }
    }

    /** Look up a rubric row by its modelFactorId (used by the SVG disconnect handler). */
    public getRubricRow(modelFactorId: string): RubricRow | undefined {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.rubric().find(r => r.modelFactorId === modelFactorId);
    }

    /** Recompute SVG wire coordinates from current DOM layout. */
    public recomputeWires(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const container = this.deckRef?.nativeElement;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const segments: WireSegment[] = [];
        for (const factor of this.rubric()) {
            if (!factor.sourceRelatedEntityID) continue;
            const sourceEl = container.querySelector<HTMLElement>(
                `[data-source-entity="${factor.sourceRelatedEntityID}"] .pb-socket--source`
            );
            const factorEl = container.querySelector<HTMLElement>(
                `[data-factor-id="${factor.modelFactorId}"] .pb-socket--factor`
            );
            if (!sourceEl || !factorEl) continue;
            const sRect = sourceEl.getBoundingClientRect();
            const fRect = factorEl.getBoundingClientRect();
            const x1 = sRect.left + sRect.width / 2 - rect.left;
            const y1 = sRect.top + sRect.height / 2 - rect.top;
            const x2 = fRect.left + fRect.width / 2 - rect.left;
            const y2 = fRect.top + fRect.height / 2 - rect.top;
            segments.push({
                factorId: factor.factorId,
                modelFactorId: factor.modelFactorId,
                sourceEntityId: factor.sourceRelatedEntityID,
                x1, y1, x2, y2,
                midX: (x1 + x2) / 2,
                midY: (y1 + y2) / 2,
            });
        }
        this.wireGeometry.set(segments);
    }

    @HostListener('window:resize')
    public onResize(): void {
        this.recomputeWires();
    }

    /** Brief "compiling" flash on the sandbox column whenever the rubric changes. */
    private pulseCompile(): void {
        this.flashing.set(true);
        if (this.flashTimer) clearTimeout(this.flashTimer);
        this.flashTimer = setTimeout(() => this.flashing.set(false), 280);
    }

    /**
     * A rubric weight slider moved (pct 0–100). Update the row immediately for a live bar AND
     * flip the preview into a "recomputing" state right away (instant feedback), then debounce:
     * persist the changed weight(s) and re-run the preview so the distribution shifts as you tune.
     * (With a single factor the weight cancels out, so the visible effect needs ≥2 factors.)
     */
    public onWeightInput(modelFactorId: string, pct: number): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.rubric.set(this.rubric().map((r) => (r.modelFactorId === modelFactorId ? { ...r, weight: pct } : r)));
        this.recomputeSampleOptimistic();             // OPTIMISTIC: update the sample score instantly, client-side
        this.pulseCompile();                          // compile-flash on Column 3 (proves live execution)
        this.pendingWeights.set(modelFactorId, pct / 100);
        if (this.previewed()) this.tuning.set(true);  // subtle background-sync cue for the distribution
        if (this.tuneTimer) clearTimeout(this.tuneTimer);
        this.tuneTimer = setTimeout(() => void this.applyTuning(), 400);
    }

    /** Recompute the sample member's score + waterfall INSTANTLY from cached normalized values ×
     *  current weights (engine formula: Σwᵢ·normᵢ / Σwᵢ × 100). The debounced server preview
     *  silently corrects any drift. No-op until a server preview has seeded the norms. */
    private recomputeSampleOptimistic(): void {
        const sample = this.sampleMember();
        if (!sample || this.sampleNorms.size === 0) return;
        let num = 0, den = 0;
        const contribs: Contribution[] = [];
        // Keep each factor's "why" while weights move (optimistic re-score has no fresh server reason).
        const whyByLabel = new Map(this.contributions().map((c) => [c.label, c.explanation]));
        for (const r of this.rubric()) {
            const norm = this.sampleNorms.get(r.modelFactorId);
            if (norm == null) continue;
            const w = r.weight / 100;
            num += w * norm;
            den += w;
            contribs.push({ label: r.name, value: Math.round(w * norm * 100) / 100, explanation: whyByLabel.get(r.name) ?? null });
        }
        const score = den > 0 ? Math.round((num / den) * 100) : 0;
        const band = this.bands().find((b) => score >= b.min && score <= b.max) ?? null;
        this.sampleMember.set({ name: sample.name, score, band: band?.key ?? sample.band, bandLabel: band?.label ?? sample.bandLabel });
        this.contributions.set(contribs);
    }

    /** Flush pending weight edits to the DB, then re-preview. Clears the tuning flag when done. */
    private async applyTuning(): Promise<void> {
        try {
            const edits = [...this.pendingWeights.entries()];
            this.pendingWeights.clear();
            for (const [id, w] of edits) await this.factorService.updateWeight(id, w);
            if (this.previewed()) await this.simulate();
        } finally {
            this.tuning.set(false);
        }
    }

    // ── In-context band editing (anchored popover) ───────────────────────────────────────────
    /** Element to restore focus to when a popover closes (smart focus management). */
    private lastFocused: HTMLElement | null = null;

    /** The loaded band row for a band key (its min/max), for display in the legend row + popover. */
    public bandFor(key: BandKey): BandEditVM | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.bands().find((b) => b.key === key) ?? null;
    }

    /** Open the inline range editor for a band — seed the draft, then autofocus + select the min
     *  input so the user can type immediately. Remembers the prior focus to restore on close. */
    public openBandEditor(key: BandKey): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        const b = this.bands().find((x) => x.key === key);
        if (!b) return;
        this.lastFocused = document.activeElement as HTMLElement | null;
        this.addingBand.set(false);
        this.bandDraftLabel.set(b.label);
        this.bandDraftMin.set(b.min);
        this.bandDraftMax.set(b.max);
        this.editingBandKey.set(key);
        queueMicrotask(() => {
            const el = this.hostRef.nativeElement.querySelector?.(".sonar-bandpop__input") as HTMLInputElement | null;
            el?.focus();
            el?.select();
        });
    }

    /** Close the band popover and return focus to where it was. */
    public closeBandEditor(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!this.editingBandKey()) return;
        this.editingBandKey.set(null);
        this.lastFocused?.focus?.();
        this.lastFocused = null;
    }

    /** Persist the edited band label + range, update locally + optimistically, then silently
     *  re-preview so the distribution reflects the new bands. */
    public async saveBandRange(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const key = this.editingBandKey();
        const b = key ? this.bands().find((x) => x.key === key) : null;
        if (!b || this.bandSaving()) return;
        const label = this.bandDraftLabel().trim() || b.label;
        const min = Math.round(this.bandDraftMin());
        const max = Math.round(this.bandDraftMax());
        this.bandSaving.set(true);
        try {
            if (!(await this.bandService.updateBand(b.id, label, min, max))) {
                this.toast.error("Couldn't update that band. Please try again.");
                return;
            }
            this.bands.set(this.bands().map((x) => (x.id === b.id ? { ...x, label, min, max } : x)));
            this.recomputeSampleOptimistic();          // sample's band may change instantly
            this.closeBandEditor();
            if (this.previewed()) { this.tuning.set(true); void this.applyTuning(); } // silent distribution sync
        } finally {
            this.bandSaving.set(false);
        }
    }

    /** Delete the band currently open in the editor, then reload + re-preview. */
    public async deleteBand(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const key = this.editingBandKey();
        const b = key ? this.bands().find((x) => x.key === key) : null;
        if (!b || this.bandSaving()) return;
        this.bandSaving.set(true);
        try {
            if (!(await this.bandService.deleteBand(b.id))) { this.toast.error("Couldn't delete that band."); return; }
            this.closeBandEditor();
            const m = this.selectedModel();
            if (m) await this.selectModel(m.ID);
        } finally {
            this.bandSaving.set(false);
        }
    }

    /** Open the inline "+ Add band" form, seeded to start where the last band ends. */
    public openAddBand(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.editingBandKey.set(null);
        const last = this.bands()[this.bands().length - 1];
        this.bandDraftLabel.set("");
        this.bandDraftMin.set(last ? Math.min(100, last.max) : 0);
        this.bandDraftMax.set(100);
        this.addingBand.set(true);
        queueMicrotask(() => {
            const el = this.hostRef.nativeElement.querySelector?.(".sonar-bandadd__input") as HTMLInputElement | null;
            el?.focus();
            el?.select();
        });
    }
    public closeAddBand(): void { this.addingBand.set(false); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Create a new band (creating the model's band set first if it has none), then reload. */
    public async createBand(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const model = this.selectedModel();
        if (!model || this.bandSaving()) return;
        this.bandSaving.set(true);
        try {
            let bandSetId = model.BandSetID;
            if (!bandSetId) {
                const set = await this.bandService.saveSet({ name: `${model.Name} bands` });
                if (!set) { this.toast.error("Couldn't create a band set."); return; }
                bandSetId = set.ID;
                await this.modelService.setBandSet(model.ID, bandSetId);
            }
            const saved = await this.bandService.saveBand({
                bandSetID: bandSetId,
                label: this.bandDraftLabel().trim() || "New band",
                minScore: Math.round(this.bandDraftMin()),
                maxScore: Math.round(this.bandDraftMax()),
                severity: this.bands().length,
                colorHex: "#8b5cf6",
                isTerminal: false,
            });
            if (!saved) { this.toast.error("Couldn't add that band."); return; }
            this.addingBand.set(false);
            await this.selectModel(model.ID);
        } finally {
            this.bandSaving.set(false);
        }
    }

    // ── Graph drag-to-map: drag an available entity chip onto the canvas to wire it ──────────
    /** Begin dragging an available-entity chip; carry its ID for the drop. */
    public onSourceDragStart(entityId: string, ev: DragEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.dataTransfer?.setData("text/plain", entityId);
        if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "copy";
    }
    /** Canvas is a valid drop target while dragging an entity. */
    public onGraphDragOver(ev: DragEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
        this.graphDropActive.set(true);
    }
    public onGraphDragLeave(): void { this.graphDropActive.set(false); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Drop an entity onto the canvas → wire it as a data source. */
    public async onGraphDrop(ev: DragEvent): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.preventDefault();
        this.graphDropActive.set(false);
        const entityId = ev.dataTransfer?.getData("text/plain");
        if (entityId) { this.newSourceId.set(entityId); await this.addSource(); }
    }

    // ── Drag-and-drop rubric reorder ─────────────────────────────────────────────────────────
    /** Begin dragging the factor at `index`. */
    public onFactorDragStart(index: number): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.isPublished()) return;
        this.dragIndex.set(index);
    }

    /** Hovering over `index` while dragging — reorder the list live (optimistic) for a smooth feel. */
    public onFactorDragOver(index: number, ev: DragEvent): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        ev.preventDefault();
        const from = this.dragIndex();
        this.dragOverIndex.set(index);
        if (from == null || from === index) return;
        const list = [...this.rubric()];
        const [moved] = list.splice(from, 1);
        list.splice(index, 0, moved);
        this.rubric.set(list);
        this.dragIndex.set(index);
    }

    /** Drop / end — clear drag state and silently persist the new DisplayOrder. */
    public onFactorDragEnd(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.dragIndex.set(null);
        this.dragOverIndex.set(null);
        if (this.reorderTimer) clearTimeout(this.reorderTimer);
        const ids = this.rubric().map((r) => r.modelFactorId);
        this.reorderTimer = setTimeout(() => void this.factorService.reorder(ids), 300);
    }

    // ── Keyboard-first workflow ──────────────────────────────────────────────────────────────
    /** Global hotkeys: ⌘/Ctrl+S or 's' = Simulate · 'a' = Add factor · Esc = close popover/modal.
     *  Ignored while typing in a field (except Escape) so it doesn't hijack normal input. */
    @HostListener("document:keydown", ["$event"])
    public onHotkey(ev: KeyboardEvent): void {
        const el = ev.target as HTMLElement | null;
        const tag = el?.tagName?.toLowerCase();
        const typing = tag === "input" || tag === "textarea" || tag === "select" || !!el?.isContentEditable;
        if (ev.key === "Escape") {
            if (this.wiringSourceId()) { this.cancelWiring(); ev.preventDefault(); return; }
            if (this.editingBandKey()) { this.closeBandEditor(); ev.preventDefault(); }
            else if (this.addingSource()) { this.addingSource.set(false); }
            else if (this.activeView() !== "rubric") { this.activeView.set("rubric"); }
            return;
        }
        const meta = ev.metaKey || ev.ctrlKey;
        if (meta && ev.key.toLowerCase() === "s") {
            ev.preventDefault();
            if (this.selectedModelId() && !this.simulating()) void this.simulate();
            return;
        }
        if (typing || meta || ev.altKey) return;
        if (ev.key === "s") {
            if (this.selectedModelId() && !this.simulating()) void this.simulate();
        } else if (ev.key === "a") {
            ev.preventDefault();
            this.openFactorCreate();
        }
    }

    /** Remove a factor from the rubric (unbinds its Model Factor), then refresh. */
    public async removeFactor(modelFactorId: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (!id || this.factorBusy() || this.isPublished()) return;
        this.factorBusy.set(true);
        try {
            if (await this.factorService.unbind(modelFactorId)) {
                this.rubric.set(await this.factorService.rubricForModel(id));
                await this.sidebar?.refresh();
                this.bus.publish({ topic: "config", modelId: id });
            } else {
                this.toast.error("Couldn't remove that signal. Please try again.");
            }
        } finally {
            this.factorBusy.set(false);
        }
    }

    /** Map another entity into the model as a data source, then refresh context. Ambiguous sources
     *  (reachable several FK ways) ARE addable here; the path is chosen in-context in the factor
     *  builder when the source is first used for a signal (see sonar-factor-builder). */
    public async addSource(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const model = this.selectedModel();
        const entityId = this.newSourceId();
        if (!model || !entityId || this.sourceBusy() || this.isPublished()) return;
        // Reachable several FK ways? Resolve the join path HERE via a structured pick (the path is a
        // chosen option, never a free-text blob) before wiring it — instead of deferring to later.
        if (this.availableEntities().find((e) => e.id === entityId)?.ambiguous) {
            this.openSourceTie(entityId, model.AnchorEntityID);
            return;
        }
        await this.commitSource(entityId, undefined); // unique/direct path → engine auto-resolves
    }

    /** Build the path options for an ambiguous source and open the picker. */
    private openSourceTie(entityId: string, anchorEntityId: string): void {
        const business = new Metadata().Entities.filter((e) => IsBusinessEntity(e));
        const nameOf = (id: string): string => business.find((e) => e.ID === id)?.Name ?? id;
        const options = candidatePaths(business, anchorEntityId, entityId)
            .map((p) => ({ label: describePath(p, nameOf), relationshipPath: toRelationshipPath(p) }));
        this.pendingSourceTie.set({ entityId, entityName: nameOf(entityId), options });
    }

    /** User picked a path for the ambiguous source → wire it with that explicit path. */
    public async confirmSourcePath(relationshipPath: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const tie = this.pendingSourceTie();
        if (!tie) return;
        await this.commitSource(tie.entityId, relationshipPath);
        this.pendingSourceTie.set(null);
    }

    /** Abandon an in-progress ambiguous-source pick. */
    public cancelSourceTie(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.pendingSourceTie.set(null);
        this.newSourceId.set(null);
    }

    /** Persist a data source (optionally with an explicit, structured relationship path) + refresh. */
    private async commitSource(entityId: string, relationshipPath: string | undefined): Promise<void> {
        const model = this.selectedModel();
        if (!model || this.sourceBusy() || this.isPublished()) return;
        this.sourceBusy.set(true);
        try {
            const ent = new Metadata().Entities.find((e) => e.ID === entityId);
            const alias = (ent?.Name ?? entityId).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
            const added = await this.modelService.addDataSource({ modelId: model.ID, relatedEntityID: entityId, alias, relationshipPath });
            if (!added) { this.toast.error("Couldn't add that data source. Please try again."); return; }
            this.newSourceId.set(null);
            this.addingSource.set(false);
            await this.loadModelContext(model);
            this.toast.success(`Added ${ent?.DisplayName || ent?.Name || "data source"} as a data source.`);
        } finally {
            this.sourceBusy.set(false);
        }
    }

    /** Remove a data source (deletes its Model Related Entity), then refresh context. */
    public async removeSource(modelRelatedEntityId: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const model = this.selectedModel();
        if (!model || this.sourceBusy() || this.isPublished()) return;
        this.sourceBusy.set(true);
        try {
            if (await this.modelService.removeDataSource(modelRelatedEntityId)) await this.loadModelContext(model);
            else this.toast.error("Couldn't remove that data source. Please try again.");
        } finally {
            this.sourceBusy.set(false);
        }
    }

    /** Select a model in the rail and hydrate the full entity + its context. Also publishes
     *  the choice to the shared current-model context so other surfaces stay in sync.
     *
     *  Flushes any debounced population-filter write FIRST: the save is 500ms behind the keystroke,
     *  so switching models right after typing would otherwise drop the tail of the edit — and worse,
     *  land it against the model the user just left. */
    public async selectModel(id: string): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await this.flushPopulationSave();
        this.selectedModelId.set(id);
        this.current.select(id);
        const model = await this.modelService.get(id);
        this.selectedModel.set(model);
        await this.loadModelContext(model);
    }

    /** Load everything the surface shows for a model: anchor, population, sources, rubric. */
    private async loadModelContext(model: mjBizAppsSonarScoreModelEntity | null): Promise<void> {
        if (!model) {
            this.relatedEntities.set([]);
            this.factorSources.set([]);
            this.rubric.set([]);
            this.anchorName.set("—");
            this.population.set(null);
            this.populationTotal.set(null);
            this.populationFilterFields = [];
            this.populationFilter = CreateEmptyFilter();
            this.authoredPopulationFilter = this.populationFilter;
            this.persistedPopulationFilter = null;
            this.populationIncomplete.set(false);
            this.scoreEveryone.set(true);
            return;
        }
        await this.setVersionLabel(model);

        const md = new Metadata();
        const anchor = md.Entities.find((e) => e.ID === model.AnchorEntityID);
        this.anchorName.set(anchor?.DisplayName || anchor?.Name || "—");

        // Population filter: the anchor's real columns + the model's saved filter.
        this.populationFilterFields = anchor
            ? anchor.Fields
                  .filter((f) => !f.IsPrimaryKey && !f.Name.startsWith("__mj_"))
                  .map((f) => ({ name: f.Name, displayName: f.DisplayName || f.Name, type: this.filterFieldType(f.Type) }))
            : [];
        // Reset the builder to what's actually stored (the one legitimate write to the seed input).
        this.populationFilter = this.parsePopulationFilter(model.PopulationFilter);
        this.authoredPopulationFilter = this.populationFilter;
        this.persistedPopulationFilter = model.PopulationFilter ?? null;
        this.populationIncomplete.set(false);
        this.scoreEveryone.set(this.populationFilter.filters.length === 0);
        this.populationHasRelatedCondition.set(this.hasRelatedCondition(this.populationFilter));

        // The REAL scored scope, with the population filter applied, from the engine (which owns the
        // filter→SQL compiler). This used to be a bare whole-entity count_only printed as the scope,
        // so a model narrowed to 66 members still read "2,000 in population".
        this.population.set(null);
        this.populationTotal.set(null);
        await this.refreshPopulationCount(model.ID);

        // Data sources wired into the model (shaped for both the info card and the factor picker).
        const sources = await this.modelService.dataSources(model.ID);
        this.factorSources.set(sources.map((s) => {
            const ent = md.Entities.find((e) => e.ID === s.RelatedEntityID);
            return { id: s.ID, alias: s.Alias, label: ent?.DisplayName || ent?.Name || s.Alias, relatedEntityID: s.RelatedEntityID, relationshipPath: s.RelationshipPath };
        }));
        this.relatedEntities.set(sources.map((s) => {
            const ent = md.Entities.find((e) => e.ID === s.RelatedEntityID);
            return { id: s.ID, relatedEntityID: s.RelatedEntityID, alias: s.Alias, label: ent?.DisplayName || ent?.Name || s.Alias, source: s.SourceSystemTag || "—" };
        }));

        // The model's rubric (Model Factors joined to Factors).
        this.rubric.set(await this.factorService.rubricForModel(model.ID));
        queueMicrotask(() => this.recomputeWires());

        // Band set (count for the publish gate + editable rows for in-context range tweaking).
        const bandRows = model.BandSetID ? await this.bandService.getBands(model.BandSetID) : [];
        this.bandCount.set(bandRows.length);
        const allSeverities = bandRows.map((b) => b.Severity);
        this.bands.set(bandRows.map((b) => ({ id: b.ID, label: b.Label, min: b.MinScore ?? 0, max: b.MaxScore ?? 0, key: bandKeyFromSeverity(b.Severity, allSeverities) })));
        this.editingBandKey.set(null);

        // Recompute busy/progress state is keyed by model ID (see recomputeRuns), so switching
        // models needs no reset here — the button's computed label simply reflects whichever
        // model is now selected, and a run still in flight for another model keeps streaming.

        // Auto-run the live preview so the sandbox populates without a manual "Simulate" click —
        // the right rail is a LIVE sandbox now. Reset first; only preview when there's a rubric to
        // score (and bands to map into). Fire-and-forget so model switching stays snappy.
        this.previewed.set(false);
        this.bandDist.set([]);
        this.sampleMember.set(null);
        this.contributions.set([]);
        if (this.rubric().length > 0 && this.bandCount() > 0) void this.simulate();
    }

    /** Header version label: "Published · v3" when active (resolving the current version's number),
     *  else the draft notice. */
    private async setVersionLabel(model: mjBizAppsSonarScoreModelEntity): Promise<void> {
        if (model.Status !== "Active") {
            this.versionLabel.set("Draft — unpublished changes");
            return;
        }
        let label = "Published";
        if (model.CurrentVersionID) {
            const res = await new RunView().RunView<{ VersionNumber: number }>({
                EntityName: "MJ_BizApps_Sonar: Score Model Versions",
                ExtraFilter: `ID='${sqlString(model.CurrentVersionID)}'`,
                Fields: ["VersionNumber"],
                MaxRows: 1,
                ResultType: "simple",
            });
            const v = res.Success ? res.Results?.[0] : null;
            if (v) label = `Published · v${v.VersionNumber}`;
        }
        this.versionLabel.set(label);
    }

    /** A rollback published a new version — reload the model context (rubric + status + version changed). */
    public async onVersionRestored(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (id) await this.selectModel(id);
        await this.sidebar?.refresh();
        if (id) this.bus.publish({ topic: "config", modelId: id });
    }

    /** A version was published — refresh the model context (status flips) and return to the rubric. */
    public async onPublished(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        // Publishing SNAPSHOTS the live config, so any debounced population-filter write has to land
        // before the snapshot is taken — otherwise the version is frozen without the user's last edit.
        await this.flushPopulationSave();
        // Optimistically flip Status so the lock banner renders the moment the modal closes,
        // without waiting for the DB round-trip. Signal equality is reference-based, so toggle
        // through null to force computed re-evaluation.
        const cur = this.selectedModel();
        if (cur) {
            cur.Status = "Active";
            this.selectedModel.set(null);
            this.selectedModel.set(cur);
        }
        this.activeView.set("rubric"); // close modal immediately
        // Background: full DB re-fetch (updates version label, rubric, sidebar counts, etc.)
        if (id) {
            await this.selectModel(id);
            await this.sidebar?.refresh();
            this.bus.publish({ topic: "config", modelId: id });
        }
    }

    /**
     * Run a live preview via the "Sonar: Preview Model" Action (engine computeScores, no
     * persistence) and populate the right rail with the real band distribution + sample member.
     */
    public async simulate(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (!id || this.simulating()) return;
        this.simulating.set(true);
        this.previewError.set("");
        try {
            const res = await this.engine.previewModel(id);
            if (res.errors.length > 0) this.previewError.set(res.errors[0]);
            this.previewTotal.set(res.totalScored ?? 0);
            const bandsByLabel = new Map(this.bands().map((b) => [b.label, b.key]));
            this.bandDist.set((res.bandDistribution ?? []).map((b) => ({ label: b.label, pct: b.pct, band: bandsByLabel.get(b.label) ?? bandKey(b.label) })));
            const sample = res.sampleMember;
            if (sample) {
                const name = await resolveAnchorName(this.selectedModel()?.AnchorEntityID ?? null, sample.anchorId);
                this.sampleMember.set({ name, score: sample.score, band: bandsByLabel.get(sample.band ?? "") ?? bandKey(sample.band ?? ""), bandLabel: sample.band ?? "Unscored" });
                const nameByFactor = new Map(this.rubric().map((r) => [r.modelFactorId, r.name]));
                this.contributions.set((sample.contributions ?? []).map((c) => ({ label: nameByFactor.get(c.modelFactorId) ?? "Signal", value: c.value, explanation: c.explanation })));
                // Cache each factor's normalized value (server value = weightᵢ·normᵢ) for optimistic re-scoring.
                this.sampleNorms = new Map();
                const wByFactor = new Map(this.rubric().map((r) => [r.modelFactorId, r.weight / 100]));
                for (const c of sample.contributions ?? []) {
                    const w = wByFactor.get(c.modelFactorId) ?? 0;
                    if (w > 0) this.sampleNorms.set(c.modelFactorId, c.value / w);
                }
            } else {
                this.sampleMember.set(null);
                this.contributions.set([]);
                this.sampleNorms = new Map();
            }
            this.previewed.set(true);
        } finally {
            this.simulating.set(false);
        }
    }

    /** True once the model is published (a recompute can persist scores against its version). */
    public readonly canRecompute = computed(() => this.selectedModel()?.Status === "Active");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Published models are LOCKED for editing — scores stay reproducible against the current
     *  version. Rubric/factor/source/band/population edits are disabled until the model is
     *  unpublished to a draft (then re-published as a new version). */
    public readonly isPublished = computed(() => this.selectedModel()?.Status === "Active");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Archive is only available for Draft models. Published models must be unpublished first;
     *  already-archived models have no valid transition to archive again. */
    public readonly canArchive  = computed(() => this.selectedModel()?.Status === "Draft");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly unpublishing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly archiving = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly archiveConfirming = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Drop a published model back to Draft so it can be edited, then refresh + return to the rubric. */
    public async unpublishToEdit(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (!id || this.unpublishing()) return;
        this.unpublishing.set(true);
        try {
            if (await this.modelService.unpublishToDraft(id)) {
                await this.selectModel(id);
                await this.sidebar?.refresh();
                // Status flipped: every other surface's rail chip is now wrong, and its config is
                // about to change. `config` also bumps `models` for the rails.
                this.bus.publish({ topic: "config", modelId: id });
                this.toast.success("Unpublished to a draft — edit freely, then publish a new version.");
            } else {
                this.toast.error("Couldn't unpublish this model. Please try again.");
            }
        } finally {
            this.unpublishing.set(false);
        }
    }

    public archiveRequest(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!this.archiveConfirming()) { this.archiveConfirming.set(true); return; }
        void this.confirmArchive();
    }

    public cancelArchive(): void { this.archiveConfirming.set(false); }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    private async confirmArchive(): Promise<void> {
        const id = this.selectedModelId();
        if (!id || this.archiving()) return;
        this.archiving.set(true);
        this.archiveConfirming.set(false);
        try {
            if (await this.modelService.archive(id)) {
                await this.sidebar?.refresh();
                this.selectedModelId.set(null);
                this.selectedModel.set(null);
                this.bus.publish({ topic: "models" });
                this.toast.success("Model archived.");
            } else {
                this.toast.error("Couldn't archive this model. Please try again.");
            }
        } finally {
            this.archiving.set(false);
        }
    }

    /**
     * Recompute the model: compute AND persist a full run via the "Sonar: Recompute Model"
     * Action (needs a published model). Surfaces the outcome inline, then re-runs the preview
     * so the right rail reflects the just-persisted distribution.
     */
    public async recompute(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedModelId();
        if (!id || this.recomputeRuns().has(id)) return;
        // Capture the name now: the toast lands when the run finishes, which may be after the
        // user has switched models — so it must name the model it's actually reporting on.
        const modelName = this.selectedModel()?.Name ?? "Model";
        // Seed the run entry with total 0 (no progress yet) so the button flips to "Recomputing…"
        // for THIS model immediately, keyed by id so a model switch can't clobber it.
        this.setRecomputeRun(id, { processed: 0, total: 0 });
        try {
            const res = await this.engine.recompute(id, (processed, total) => {
                // Keyed by id, so it survives model switches — the label computed only surfaces it
                // when this model is the selected one; switching back reconnects to live progress.
                this.setRecomputeRun(id, { processed, total });
            });
            if (res.errors.length > 0 || res.status === "Failed") {
                this.toast.error(`${modelName}: ${res.errors[0] || "Recompute failed."}`);
            } else {
                this.toast.success(`${modelName} recompute ${res.status.toLowerCase()} — ${res.recordsScored} member${res.recordsScored === 1 ? "" : "s"} scored.`);
                // THE reason the bus exists: this run just wrote Score / ScoreHistory /
                // ScoreBandTransition rows that Portfolio, Engagement Manager and the model dashboard
                // are all still showing the previous version of. Published against `id`, not the
                // current selection, so it's correct even if the user switched models mid-run.
                this.bus.publish({ topic: "scores", modelId: id });
                // Only refresh the right rail if we're still on the model we recomputed — otherwise
                // simulate() would re-score whatever model the user switched TO.
                if (this.selectedModelId() === id) await this.simulate();
            }
        } finally {
            this.setRecomputeRun(id, null);
        }
    }
}
