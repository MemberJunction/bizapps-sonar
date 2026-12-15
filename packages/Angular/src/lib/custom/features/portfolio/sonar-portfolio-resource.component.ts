import { Component, OnInit, computed, effect, inject, signal } from "@angular/core";
import { RegisterClass } from "@memberjunction/global";
import { BaseResourceComponent } from "@memberjunction/ng-shared";
import { ResourceData } from "@memberjunction/core-entities";
import { Metadata } from "@memberjunction/core";
import { ChartColor, ChartSeries, DonutSlice } from "@memberjunction/ng-charts";
import { mjBizAppsSonarScoreModelEntity } from "@mj-biz-apps/sonar-entities";
import { ScoreModelService } from "../../core/services/score-model.service";
import { CurrentModelService } from "../../core/services/current-model.service";
import { SonarDataBusService } from "../../core/services/sonar-data-bus.service";
import { BandKey, BandSlice, OverviewTrend, ScoreReadService } from "../../core/services/score-read.service";

const BAND_ORDER: BandKey[] = ["healthy", "watch", "atrisk", "critical"];
const MS_PER_DAY = 86_400_000;

const BAND_COLORS: Record<BandKey, ChartColor> = {
    healthy:  "var(--mj-status-success)",
    watch:    "var(--mj-status-info)",
    atrisk:   "var(--mj-status-warning)",
    critical: "var(--mj-status-error)",
};

const BAND_LABELS: Record<BandKey, string> = {
    healthy:  "Healthy",
    watch:    "Watch",
    atrisk:   "At Risk",
    critical: "Critical",
};

/** One model's aggregated data for the portfolio view. */
interface PortfolioSlot {
    model: mjBizAppsSonarScoreModelEntity;
    /** Distribution in BAND_ORDER so the Marimekko stacks consistently. */
    distribution: BandSlice[];
    scoredCount: number;
    lastDay: string | null;
    prevDay: string | null;
    staleDays: number | null;
    recovered: number;
    slipped: number;
    net: number;
    trend: OverviewTrend | null;
    loading: boolean;
}

/** One row in the per-model insight (distribution) table. */
interface InsightRow { key: BandKey; label: string; count: number; pct: number; delta: number | null; }
/** One column in the band-mix history chart. */
interface MixCol { label: string; segments: { key: BandKey; pct: number }[]; }

function emptySlot(model: mjBizAppsSonarScoreModelEntity): PortfolioSlot {
    return { model, distribution: [], scoredCount: 0, lastDay: null, prevDay: null, staleDays: null, recovered: 0, slipped: 0, net: 0, trend: null, loading: true };
}

/** 0 = most urgent (slippage), 3 = least (no movement). Used for sort ordering. */
function slotUrgency(s: PortfolioSlot): number {
    if (s.slipped > 0) return 0;
    if (s.distribution.some(d => d.key === "critical" && d.count > 0)) return 1;
    if (s.recovered > 0) return 2;
    return 3;
}

function daysSince(day: string): number {
    const [y, m, d] = day.split("-").map(Number);
    return Math.floor((Date.now() - new Date(y, (m ?? 1) - 1, d ?? 1).getTime()) / MS_PER_DAY);
}

/**
 * Sonar Portfolio — the cross-model command center. Shows all active scoring models simultaneously
 * via a proportional band distribution chart (Marimekko), aggregate KPIs, a movement table, and
 * a compact sidebar list sorted by urgency. Reached via the nav DriverClass 'SonarPortfolioResource'.
 *
 * Data loading: distribution + trend for each model are fetched in parallel; a second wave fetches
 * band flows (recovered/slipped counts) for models with ≥ 2 recompute snapshots.
 */
@RegisterClass(BaseResourceComponent, "SonarOverviewResource")
@Component({
    standalone: false,
    selector: "sonar-portfolio-resource",
    templateUrl: "./sonar-portfolio-resource.component.html",
    styleUrls: [
        "../../shared/styles/sonar-shell.css",
        "./sonar-portfolio-resource.component.css",
    ],
})
export class SonarPortfolioResourceComponent extends BaseResourceComponent implements OnInit {
    private readonly modelService = inject(ScoreModelService);
    private readonly scoreRead = inject(ScoreReadService);
    /** Shared cross-surface model selection — set before opening triage so Engagement lands scoped. */
    private readonly current = inject(CurrentModelService);
    private readonly bus = inject(SonarDataBusService);

    public readonly loaded = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** A manual refresh is in flight (drives the Refresh button's spinner/disabled state). */
    public readonly refreshing = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly slots = signal<PortfolioSlot[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // ── Cross-surface invalidation ─────────────────────────────────────────────
    /** Summed bus revision this surface's contents already reflect; null before the first baseline. */
    private seenRevision: number | null = null;

    /**
     * Re-read when a recompute or config change lands for ANY model on screen. Unlike the single-model
     * surfaces this watches the whole set, so it reads `models` plus every displayed model's topics.
     *
     * Reading `slots()` here is intentional and safe despite `refresh()` writing it: revisions only
     * ever increase, so after a refresh the sum is unchanged and the slot-driven re-run short-circuits
     * on `seen === revision`. That's what stops refresh → slots → effect → refresh from looping.
     */
    private readonly watchInvalidations = effect(() => {
        let revision = this.bus.revision({ topic: "models" });
        for (const slot of this.slots()) {
            revision +=
                this.bus.revision({ topic: "scores", modelId: slot.model.ID }) +
                this.bus.revision({ topic: "config", modelId: slot.model.ID });
        }
        const seen = this.seenRevision;
        this.seenRevision = revision;
        if (seen === null || seen === revision) return;
        void this.refresh();
    });

    /** Which Marimekko mode is active: proportional (width = member count) or normalized (equal widths). */
    public readonly chartView = signal<"proportional" | "normalized">("proportional");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** ID of the Marimekko column currently under the mouse — drives the hover info panel. */
    public readonly hoveredSlotId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly hoveredSlot = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.hoveredSlotId();
        return id ? (this.mekSlots().find(s => s.model.ID === id) ?? null) : null;
    });

    /** ID of the sidebar model currently focused — drives Distribution + History lenses. */
    public readonly selectedSlotId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly focusedSlot = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const id = this.selectedSlotId();
        if (id) return this.slots().find(s => s.model.ID === id) ?? null;
        // Default to the most urgent active scored model so Distribution/History always have content.
        return this.mekSlots()[0] ?? this.sortedSlots()[0] ?? null;
    });

    /** Which chart lens is active in the main card. */
    public readonly lensView = signal<"marimekko" | "distribution" | "history">("marimekko");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    // ── @memberjunction/ng-charts configurations ───────────────────────────────

    /** Overview: horizontal stacked bar — one row per model, bands as segments. */
    public readonly overviewChart = computed<{  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        categories: string[];
        series: ChartSeries[];
        height: number;
    }>(() => {
        const slots = this.mekSlots();
        return {
            categories: slots.map(s => s.model.Name),
            series: BAND_ORDER.map(key => ({
                Name: BAND_LABELS[key],
                Values: slots.map(s => s.distribution.find(d => d.key === key)?.count ?? 0),
                Color: BAND_COLORS[key],
            })),
            height: Math.max(180, slots.length * 52 + 60),
        };
    });

    /** Distribution: donut chart for the focused model's band breakdown. */
    public readonly distributionChart = computed<{  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        slices: DonutSlice[];
        centerValue: string;
        ariaLabel: string;
    }>(() => {
        const slot = this.focusedSlot();
        const total = slot?.scoredCount ?? 0;
        const modelName = slot?.model.Name ?? "Model";
        return {
            slices: BAND_ORDER.map(key => ({
                Label: BAND_LABELS[key],
                Value: slot?.distribution.find(d => d.key === key)?.count ?? 0,
                Color: BAND_COLORS[key],
            })),
            centerValue: total.toLocaleString(),
            ariaLabel: `${modelName} band distribution`,
        };
    });

    /** History: 100% stacked area — smooth band-mix evolution over time. */
    public readonly historyChart = computed<{  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        categories: string[];
        series: ChartSeries[];
        ariaLabel: string;
    }>(() => {
        const slot = this.focusedSlot();
        const pts = slot?.trend?.points.slice(-8) ?? [];
        const modelName = slot?.model.Name ?? "Model";
        return {
            categories: pts.map(pt => {
                const asOfDate = pt.asOf instanceof Date ? pt.asOf : new Date(pt.asOf);
                return asOfDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
            }),
            series: BAND_ORDER.map(key => ({
                Name: BAND_LABELS[key],
                Values: pts.map(pt => pt.counts[key] ?? 0),
                Color: BAND_COLORS[key],
            })),
            ariaLabel: `${modelName} band mix history`,
        };
    });

    // ── Derived slices ─────────────────────────────────────────────────────────

    public readonly activeSlots = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.slots().filter(s => s.model.Status === "Active")
    );

    /** Marimekko: active, scored, sorted most-urgent-first (drives column order left→right). */
    public readonly mekSlots = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.activeSlots()
            .filter(s => s.scoredCount > 0)
            .sort((a, b) => slotUrgency(a) - slotUrgency(b))
    );

    /** Movement table: same set as mekSlots (active + scored), same sort. */
    public readonly tableSlots = computed(() => this.mekSlots());  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Full list for sidebar: active first, then inactive, each group by urgency. */
    public readonly sortedSlots = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        [...this.slots()].sort((a, b) => {
            const ao = a.model.Status === "Active" ? 0 : 1;
            const bo = b.model.Status === "Active" ? 0 : 1;
            return ao !== bo ? ao - bo : slotUrgency(a) - slotUrgency(b);
        })
    );

    // ── KPI aggregates ─────────────────────────────────────────────────────────

    public readonly kpiActiveCount = computed(() => this.activeSlots().length);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly kpiTotalScored = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.activeSlots().reduce((n, s) => n + s.scoredCount, 0)
    );

    public readonly kpiAtRisk = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.activeSlots().reduce((n, s) => n + this.atRiskCount(s), 0)
    );

    public readonly kpiAtRiskPct = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const scored = this.kpiTotalScored();
        return scored > 0 ? Math.round((this.kpiAtRisk() / scored) * 100) : 0;
    });

    public readonly kpiNet = computed(() =>  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.activeSlots().reduce((n, s) => n + s.net, 0)
    );

    // NOTE: the top-fold metrics (action bar + primary KPI strip) are scoped to the single
    // most-urgent model via focusedSlot(), NOT summed across models. Summing double-counts members
    // that are scored by more than one model on the same anchor entity (e.g. two lenses over the
    // same 2,000 members would read as ~4,000). Per-model counts are read straight off the slot.

    // ── BaseResourceComponent contract ─────────────────────────────────────────

    public async GetResourceDisplayName(_data: ResourceData): Promise<string> { return "Portfolio"; }
    public async GetResourceIconClass(_data: ResourceData): Promise<string> { return "fa-solid fa-layer-group"; }

    /** Triage action bar CTA → open the Engagement surface, pre-scoped to the focused (most-urgent)
     *  model so the triage list lands on exactly the members the header is calling out. */
    public async navigateToTriage(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const focus = this.focusedSlot();
        if (focus) this.current.select(focus.model.ID);
        const tabId = await this.navigationService.OpenNavItemByName("Engagement");
        if (!tabId) {
            console.warn("Sonar Portfolio: could not open the 'Engagement' nav item for triage.");
        }
    }

    // ── Lifecycle ──────────────────────────────────────────────────────────────

    public ngOnInit(): void {
        void this.loadPortfolio();
    }

    // ── Data loading ───────────────────────────────────────────────────────────

    /**
     * Re-read every model's slot after a Recompute wrote new scores elsewhere. Resource tabs stay
     * mounted, so ngOnInit never fires a second time and the portfolio would otherwise show
     * pre-recompute distributions until a browser reload.
     *
     * Preserves the rendered slots while the new reads land, so a refresh doesn't blank every
     * model to a skeleton and flash the whole Marimekko.
     */
    public async refresh(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.refreshing()) return;
        this.refreshing.set(true);
        try {
            await this.loadPortfolio(true);
        } finally {
            this.refreshing.set(false);
        }
    }

    /**
     * Load every model's slot. `preserveExisting` keeps the already-rendered slots on screen while
     * the fresh reads land (loadSlot replaces each one in place by model ID) — without it a refresh
     * would blank every slot to its skeleton and flash the whole Marimekko. Models that have no
     * slot yet are still seeded empty so there's a row for loadSlot to fill.
     */
    private async loadPortfolio(preserveExisting = false): Promise<void> {
        try {
            const models = await this.modelService.list();
            if (preserveExisting) {
                const known = new Set(this.slots().map(s => s.model.ID));
                const added = models.filter(m => !known.has(m.ID)).map(emptySlot);
                // Drop slots for models that no longer exist, keep the rest, append any new ones.
                const live = new Set(models.map(m => m.ID));
                this.slots.update(all => [...all.filter(s => live.has(s.model.ID)), ...added]);
            } else {
                this.slots.set(models.map(emptySlot));
            }
            this.loaded.set(true);
            await Promise.all(models.map(m => this.loadSlot(m)));
        } finally {
            if (!preserveExisting) {
                this.NotifyLoadComplete();
            }
        }
    }

    private async loadSlot(model: mjBizAppsSonarScoreModelEntity): Promise<void> {
        const [dist, trend] = await Promise.all([
            this.scoreRead.distributionForModel(model.ID),
            this.scoreRead.overviewTrendForModel(model.ID),
        ]);

        const lastDay = trend.days.at(-1) ?? null;
        const prevDay = trend.days.length >= 2 ? (trend.days.at(-2) ?? null) : null;
        const scoredCount = dist.total;
        const staleDays = lastDay ? daysSince(lastDay) : null;

        // Pin to BAND_ORDER so the Marimekko column-reverse stack is deterministic.
        const distribution: BandSlice[] = BAND_ORDER.map(k =>
            dist.slices.find(s => s.key === k) ?? { key: k, label: k, count: 0, pct: 0, bandId: null }
        );

        let recovered = 0;
        let slipped = 0;
        if (lastDay && prevDay) {
            const flows = await this.scoreRead.flowsBetween(model.ID, prevDay, lastDay);
            for (const f of flows) {
                if (f.worse) slipped += f.count;
                else recovered += f.count;
            }
        }

        this.slots.update(all =>
            all.map(s =>
                s.model.ID === model.ID
                    ? { model, distribution, scoredCount, lastDay, prevDay, staleDays, recovered, slipped, net: recovered - slipped, trend, loading: false }
                    : s
            )
        );
    }

    // ── Template helpers ───────────────────────────────────────────────────────

    public setChartView(v: "proportional" | "normalized"): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.chartView.set(v);
    }

    public pickSlot(id: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.selectedSlotId.set(id);
        this.lensView.set("distribution");
    }

    public setLensView(v: "marimekko" | "distribution" | "history"): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.lensView.set(v);
    }

    /** Rows for the per-model insight table — BAND_ORDER, annotated with delta vs prev snapshot. */
    public insightRows(slot: PortfolioSlot): InsightRow[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const prev = slot.trend && slot.trend.points.length >= 2 ? slot.trend.points.at(-2) ?? null : null;
        return BAND_ORDER.map(key => {
            const band = slot.distribution.find(b => b.key === key);
            const count = band?.count ?? 0;
            const pct = band?.pct ?? 0;
            const prevCount = prev ? (prev.counts[key] ?? 0) : null;
            const delta = prevCount !== null ? count - prevCount : null;
            return { key, label: band?.label ?? key, count, pct, delta };
        }).filter(r => r.count > 0);
    }

    /** Columns for the band-mix history chart — last 8 trend snapshots, each proportionally stacked. */
    public mixCols(slot: PortfolioSlot): MixCol[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const pts = slot.trend?.points.slice(-8) ?? [];
        return pts.map(pt => {
            const total = pt.total || 1;
            const asOfDate = pt.asOf instanceof Date ? pt.asOf : new Date(pt.asOf);
            const label = asOfDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
            const segments = BAND_ORDER
                .map(key => ({ key, pct: ((pt.counts[key] ?? 0) / total) * 100 }))
                .filter(s => s.pct > 0);
            return { label, segments };
        });
    }

    public deltaGood(row: InsightRow): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (row.delta === null || row.delta === 0) return false;
        return row.key === "healthy" ? row.delta > 0 : row.delta < 0;
    }

    public deltaBad(row: InsightRow): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (row.delta === null || row.delta === 0) return false;
        return row.key === "healthy" ? row.delta < 0 : row.delta > 0;
    }

    /** Flex value for a Marimekko column: member count in proportional mode, 1 in normalized. */
    public mekFlex(slot: PortfolioSlot): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.chartView() === "proportional" ? slot.scoredCount : 1;
    }

    public bandColor(key: BandKey | string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return `var(--sonar-${key})`;
    }

    public anchorName(model: mjBizAppsSonarScoreModelEntity): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return new Metadata().Entities.find(e => e.ID === model.AnchorEntityID)?.Name ?? "—";
    }

    public fmtDay(day: string | null): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!day) return "—";
        const [y, m, d] = day.split("-").map(Number);
        return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    }

    public fmtNum(n: number): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return n.toLocaleString();
    }

    public atRiskCount(slot: PortfolioSlot): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const ar = slot.distribution.find(d => d.key === "atrisk")?.count ?? 0;
        const cr = slot.distribution.find(d => d.key === "critical")?.count ?? 0;
        return ar + cr;
    }

    /** At-risk share of one model's scored members (0–100), for the scoped primary KPI sub-line. */
    public atRiskPct(slot: PortfolioSlot): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return slot.scoredCount > 0 ? Math.round((this.atRiskCount(slot) / slot.scoredCount) * 100) : 0;
    }

    /** Left-border color for sidebar rows and table dots — encodes urgency at a glance. */
    public indicatorColor(slot: PortfolioSlot): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (slot.model.Status !== "Active") return "var(--sonar-border)";
        if (slot.slipped > 0) return "var(--sonar-atrisk)";
        if (slot.distribution.some(d => d.key === "critical" && d.count > 0)) return "var(--sonar-critical)";
        if (slot.recovered > 0) return "var(--sonar-healthy)";
        return "var(--sonar-border-strong)";
    }

    /** The one number shown on the right of each sidebar row, chosen by urgency priority. */
    public sidebarCount(slot: PortfolioSlot): { value: number; label: string; tone: "warn" | "crit" | "good" | "mute" } | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (slot.loading || slot.scoredCount === 0) return null;
        if (slot.slipped > 0) return { value: slot.slipped, label: "slipped", tone: "warn" };
        const cr = slot.distribution.find(d => d.key === "critical")?.count ?? 0;
        if (cr > 0) return { value: cr, label: "critical", tone: "crit" };
        if (slot.recovered > 0) return { value: slot.recovered, label: "recovered", tone: "good" };
        const ar = slot.distribution.find(d => d.key === "atrisk")?.count ?? 0;
        if (ar > 0) return { value: ar, label: "at risk", tone: "mute" };
        return null;
    }
}
