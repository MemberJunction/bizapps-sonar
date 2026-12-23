import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RunView, type IMetadataProvider, type RunViewParams } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseDashboardPart, BuildWidgetDiscoveryFromCompiledClass } from '@memberjunction/ng-dashboard-viewer';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardHeaderDirective,
    MJIconComponent,
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceBodyDirective,
    MJSurfaceComponent,
    MJSurfaceHeaderDirective,
} from '@memberjunction/ui-primitives-core/angular';
import {
    SonarEngineBase,
    type mjBizAppsSonarScoreBandEntity,
    type mjBizAppsSonarScoreEntity,
} from '@mj-biz-apps/sonar-entities';
import {
    BaseSonarWidgetComponent,
    composeSonarAnchorDisplayName,
    formatSonarRelativeTime,
    normalizeSonarUuid,
    parseSonarTimestampMs,
    quoteSqlString,
    quoteUuidLiteral,
    SONAR_ENTITY_SCORES,
    SONAR_SOURCE_APP,
    SONAR_WIDGET_SHARED_STYLES,
    type SonarMetricTrend,
    type SonarPrimitiveTone,
    type SonarWidgetDiscoveryMetadata,
    type SonarWidgetSettingsSchema,
    type SonarWidgetSurface,
} from './sonar-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link SonarRecentMoversWidgetComponent}. */
export const SONAR_RECENT_MOVERS_WIDGET_CLASS = 'SonarRecentMoversWidget';

/** Default and maximum row caps for the Score Movers widget. */
export const DEFAULT_RECENT_MOVERS_MAX_ITEMS = 8;
export const MAX_RECENT_MOVERS_CAP = 25;

/** Filter direction for {@link SonarRecentMoversWidgetComponent}. */
export type RecentMoversDirectionFilter = 'all' | 'fallers' | 'risers';

/** Supported host surfaces for {@link SonarRecentMoversWidgetComponent}. */
export const SONAR_RECENT_MOVERS_SUPPORTED_SURFACES: readonly SonarWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const MOVER_SCORE_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'AnchorEntityID',
    'AnchorRecordID',
    'NormalizedScore',
    'PreviousNormalizedScore',
    'Delta',
    'BandID',
    'ComputedAt',
    'ScoreModel',
];

/** Projected simple-object row for `MJ_BizApps_Sonar: Scores` mover queries. */
export type RecentMoverScoreRow = Pick<
    mjBizAppsSonarScoreEntity,
    | 'ID'
    | 'ScoreModelID'
    | 'AnchorEntityID'
    | 'AnchorRecordID'
    | 'NormalizedScore'
    | 'PreviousNormalizedScore'
    | 'Delta'
    | 'BandID'
    | 'ScoreModel'
> & {
    ComputedAt?: Date | string | null;
};

/** Presentation view model for one recent score mover row. */
export interface SonarRecentMoverItem {
    readonly ScoreId: string;
    readonly ScoreModelId: string;
    readonly ModelName: string;
    readonly AnchorRecordId: string;
    readonly RecordLabel: string;
    readonly BandLabel: string;
    readonly NormalizedScore: number | null;
    readonly Delta: number;
    readonly DeltaLabel: string;
    readonly Direction: 'riser' | 'faller';
    readonly Tone: SonarPrimitiveTone;
    readonly IconName: 'arrow-up' | 'arrow-down';
    readonly ComputedAtLabel: string;
}

/** Input accepted by {@link ComputeRecentMoversSummary}. */
export interface RecentMoversComputationInput {
    readonly scores: readonly RecentMoverScoreRow[];
    readonly direction?: RecentMoversDirectionFilter;
    readonly maxItems?: number;
    readonly scopeModelId?: string | null;
    readonly modelNamesById?: ReadonlyMap<string, string>;
    readonly bandsById?: ReadonlyMap<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'Label'>>;
    readonly anchorNamesByRecordKey?: ReadonlyMap<string, string>;
    readonly hasLoadedOnce?: boolean;
    readonly nowMs?: number;
}

/** Deterministic summary view model rendered by {@link SonarRecentMoversWidgetComponent}. */
export interface SonarRecentMoversSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly FallerCount: number;
    readonly RiserCount: number;
    readonly NetDelta: number;
    readonly BiggestShiftLabel: string;
    readonly Trend: SonarMetricTrend;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly StatusTone: SonarPrimitiveTone;
    readonly StatusLabel: string;
    readonly ScopeLabel: string | null;
    readonly VisibleMovers: readonly SonarRecentMoverItem[];
}

const RECENT_MOVERS_SETTINGS_SCHEMA: SonarWidgetSettingsSchema = {
    type: 'object',
    title: 'Score Movers Settings',
    properties: {
        modelId: {
            type: 'string',
            title: 'Score Model ID',
            description: 'Optional Score Model UUID to scope movers to a single model.',
        },
        direction: {
            type: 'string',
            title: 'Direction Filter',
            description: 'Show all movers, only fallers, or only risers.',
            enum: ['all', 'fallers', 'risers'],
            default: 'all',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Movers',
            description: 'Maximum number of score movers displayed in the feed.',
            minimum: 1,
            maximum: MAX_RECENT_MOVERS_CAP,
            default: DEFAULT_RECENT_MOVERS_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_RECENT_MOVERS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    SONAR_RECENT_MOVERS_WIDGET_CLASS,
    {
        Name: SONAR_RECENT_MOVERS_WIDGET_CLASS,
        Title: 'Score Movers',
        Description:
            'Biggest recent score drops and gains across Sonar scoring models since the last recompute.',
        Icon: 'fa-solid fa-chart-line',
        SupportedSurfaces: SONAR_RECENT_MOVERS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'modelId',
                type: 'string',
                required: false,
                description: 'Optional Score Model UUID to scope movers to one model.',
            },
            {
                name: 'direction',
                type: 'string',
                required: false,
                defaultValue: 'all',
                description: 'Direction filter: all, fallers, or risers.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_RECENT_MOVERS_MAX_ITEMS,
                description: 'Maximum number of mover rows rendered in the widget.',
            },
        ],
        SettingsSchema: RECENT_MOVERS_SETTINGS_SCHEMA,
    },
);

/** Canonical widget discovery metadata descriptor for {@link SonarRecentMoversWidgetComponent}. */
export const SONAR_RECENT_MOVERS_WIDGET_METADATA: SonarWidgetDiscoveryMetadata = {
    ...BASE_RECENT_MOVERS_DISCOVERY,
    id: SONAR_RECENT_MOVERS_WIDGET_CLASS,
    title: 'Score Movers',
    description:
        'Biggest recent score drops and gains across Sonar scoring models since the last recompute.',
    category: 'Engagement & Trends',
    icon: 'fa-solid fa-chart-line',
    sourceApp: SONAR_SOURCE_APP,
    kind: 'compiled-angular',
    classRegistrationKey: SONAR_RECENT_MOVERS_WIDGET_CLASS,
    supportedSurfaces: SONAR_RECENT_MOVERS_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
};

function buildRecordKey(modelId: string, anchorRecordId: string): string {
    return `${normalizeSonarUuid(modelId)}::${anchorRecordId.trim()}`;
}

function formatSignedDelta(delta: number): string {
    const rounded = Math.round(delta);
    return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function normalizeDirection(value: string | null | undefined): RecentMoversDirectionFilter {
    if (value === 'fallers' || value === 'risers') {
        return value;
    }
    return 'all';
}

/**
 * Pure deterministic summary computation for {@link SonarRecentMoversWidgetComponent}.
 */
export function ComputeRecentMoversSummary(
    input: RecentMoversComputationInput,
): SonarRecentMoversSummary {
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_RECENT_MOVERS_CAP)
            : DEFAULT_RECENT_MOVERS_MAX_ITEMS;
    const direction = normalizeDirection(input.direction);
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const scopeModelIdNorm = normalizeSonarUuid(input.scopeModelId);

    const seenScoreIds = new Set<string>();
    const items: SonarRecentMoverItem[] = [];
    let fallerCount = 0;
    let riserCount = 0;
    let netDelta = 0;
    let biggestAbsDelta = 0;
    let biggestDelta = 0;

    for (const row of input.scores) {
        if (seenScoreIds.has(row.ID)) continue;
        seenScoreIds.add(row.ID);
        if (scopeModelIdNorm && normalizeSonarUuid(row.ScoreModelID) !== scopeModelIdNorm) {
            continue;
        }
        if (typeof row.Delta !== 'number' || !Number.isFinite(row.Delta)) {
            continue;
        }
        const roundedDelta = Math.round(row.Delta);
        if (roundedDelta === 0) {
            continue;
        }
        const rowDirection: 'riser' | 'faller' = roundedDelta > 0 ? 'riser' : 'faller';
        if (direction === 'fallers' && rowDirection !== 'faller') {
            continue;
        }
        if (direction === 'risers' && rowDirection !== 'riser') {
            continue;
        }

        if (rowDirection === 'faller') {
            fallerCount += 1;
        } else {
            riserCount += 1;
        }
        netDelta += roundedDelta;
        if (Math.abs(roundedDelta) > biggestAbsDelta) {
            biggestAbsDelta = Math.abs(roundedDelta);
            biggestDelta = roundedDelta;
        }

        const key = buildRecordKey(row.ScoreModelID, row.AnchorRecordID);
        const modelName =
            input.modelNamesById?.get(normalizeSonarUuid(row.ScoreModelID)) ??
            row.ScoreModel?.trim() ??
            'Scoring Model';
        const bandLabel = row.BandID
            ? (input.bandsById?.get(normalizeSonarUuid(row.BandID))?.Label ?? 'Unbanded')
            : 'Unbanded';
        const recordLabel = input.anchorNamesByRecordKey?.get(key) ?? row.AnchorRecordID;
        const computedMs = parseSonarTimestampMs(row.ComputedAt);

        items.push({
            ScoreId: row.ID,
            ScoreModelId: row.ScoreModelID,
            ModelName: modelName,
            AnchorRecordId: row.AnchorRecordID,
            RecordLabel: recordLabel,
            BandLabel: bandLabel,
            NormalizedScore:
                typeof row.NormalizedScore === 'number' && Number.isFinite(row.NormalizedScore)
                    ? Math.round(row.NormalizedScore)
                    : null,
            Delta: roundedDelta,
            DeltaLabel: formatSignedDelta(roundedDelta),
            Direction: rowDirection,
            Tone: rowDirection === 'riser' ? 'success' : 'error',
            IconName: rowDirection === 'riser' ? 'arrow-up' : 'arrow-down',
            ComputedAtLabel: computedMs > 0 ? formatSonarRelativeTime(computedMs, nowMs) : 'Recently',
        });
    }

    items.sort((a, b) => Math.abs(b.Delta) - Math.abs(a.Delta) || a.RecordLabel.localeCompare(b.RecordLabel));
    const totalCount = items.length;
    const visibleMovers = items.slice(0, maxItems);
    const showingCount = visibleMovers.length;
    const hasOverflow = totalCount > showingCount;

    let statusTone: SonarPrimitiveTone = 'neutral';
    let statusLabel = 'Steady';
    let trend: SonarMetricTrend = 'flat';
    if (totalCount > 0) {
        if (fallerCount > riserCount) {
            statusTone = biggestDelta <= -15 ? 'error' : 'warning';
            statusLabel = `${fallerCount} falling`;
            trend = 'down';
        } else if (riserCount > fallerCount) {
            statusTone = 'success';
            statusLabel = `${riserCount} rising`;
            trend = 'up';
        } else {
            statusTone = 'info';
            statusLabel = `${totalCount} moving`;
            trend = netDelta > 0 ? 'up' : netDelta < 0 ? 'down' : 'flat';
        }
    }

    const scopeLabel =
        scopeModelIdNorm && input.modelNamesById?.get(scopeModelIdNorm)
            ? (input.modelNamesById.get(scopeModelIdNorm) ?? null)
            : null;

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: totalCount,
        FallerCount: fallerCount,
        RiserCount: riserCount,
        NetDelta: netDelta,
        BiggestShiftLabel: biggestAbsDelta > 0 ? formatSignedDelta(biggestDelta) : '0',
        Trend: trend,
        ShowingCount: showingCount,
        HasOverflow: hasOverflow,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        ScopeLabel: scopeLabel,
        VisibleMovers: visibleMovers,
    };
}

/**
 * Compiled Angular dashboard widget highlighting the largest recent Sonar score drops and gains
 * across `home`, `dashboard`, and `desktop-widget` surfaces, composed strictly from
 * `@memberjunction/ui-primitives-core/angular`.
 */
@RegisterClass(BaseDashboardPart, SONAR_RECENT_MOVERS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'sonar-recent-movers-widget',
    imports: [
        MJSurfaceComponent,
        MJSurfaceHeaderDirective,
        MJSurfaceBodyDirective,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJStatTileComponent,
        MJMetricComponent,
        MJBadgeComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <mj-surface
            class="sonar-rm-surface"
            [class.sonar-widget-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Score Movers"
        >
            <header mjSurfaceHeader class="sonar-widget-header">
                <div class="sonar-widget-title-group">
                    <div class="sonar-widget-title-row">
                        <i class="fa-solid fa-chart-line sonar-widget-title-icon" aria-hidden="true"></i>
                        <h3 class="sonar-widget-title">Score Movers</h3>
                        @if ((!IsLoading || Summary.HasLoadedOnce) && !ErrorMessage) {
                            <mj-badge
                                [Tone]="Summary.StatusTone"
                                Variant="subtle"
                                [Size]="IsCompactSurface ? 'xs' : 'sm'"
                                [Pill]="true"
                                [Dot]="Summary.FallerCount > 0"
                                [AriaLabel]="Summary.StatusLabel"
                            >
                                {{ Summary.TotalCount }}
                            </mj-badge>
                        }
                    </div>
                    @if (!IsCompactSurface) {
                        <span class="sonar-widget-subtitle">
                            @if (Summary.ScopeLabel) {
                                {{ Summary.ScopeLabel }} · Biggest drops &amp; gains
                            } @else {
                                Biggest score drops &amp; gains since last recompute
                            }
                        </span>
                    }
                </div>

                <div class="sonar-widget-header-actions">
                    <button
                        type="button"
                        class="sonar-widget-icon-btn"
                        [disabled]="IsLoading"
                        (click)="loadContent()"
                        aria-label="Refresh Score Movers"
                        title="Refresh"
                    >
                        <i class="fa-solid fa-rotate-right" [class.fa-spin]="IsLoading" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <div mjSurfaceBody class="sonar-rm-body">
                <div class="sonar-rm-kpi-grid" [class.sonar-rm-kpi-grid-compact]="IsCompactSurface">
                    <mj-stat-tile
                        class="sonar-rm-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="ErrorMessage ? 'error' : Summary.FallerCount > 0 ? 'error' : 'neutral'"
                        Label="Falling"
                        [Value]="ErrorMessage ? '—' : Summary.FallerCount"
                        [IconName]="IsCompactSurface ? null : 'arrow-down'"
                        [IconTone]="ErrorMessage ? 'error' : Summary.FallerCount > 0 ? 'error' : 'neutral'"
                        [AriaLabel]="'Falling scores: ' + Summary.FallerCount"
                    />
                    <mj-stat-tile
                        class="sonar-rm-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="Summary.RiserCount > 0 ? 'success' : 'neutral'"
                        Label="Rising"
                        [Value]="ErrorMessage ? '—' : Summary.RiserCount"
                        [IconName]="IsCompactSurface ? null : 'arrow-up'"
                        [IconTone]="Summary.RiserCount > 0 ? 'success' : 'neutral'"
                        [AriaLabel]="'Rising scores: ' + Summary.RiserCount"
                    />
                    @if (!IsCompactSurface) {
                        <mj-stat-tile
                            class="sonar-rm-tile"
                            Level="elevated"
                            Elevation="sm"
                            Size="sm"
                            [Tone]="Summary.StatusTone"
                            Label="Biggest Shift"
                            [Value]="ErrorMessage ? '—' : Summary.BiggestShiftLabel"
                            IconName="chart-line"
                            [IconTone]="Summary.StatusTone"
                            [AriaLabel]="'Biggest score shift: ' + Summary.BiggestShiftLabel"
                        />
                    }
                </div>

                <mj-card
                    class="sonar-rm-list-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    Gap="sm"
                    AriaLabel="Recent score movers"
                >
                    <div mjCardHeader class="sonar-rm-card-header">
                        <span class="sonar-rm-card-title">Largest Shifts</span>
                        <div class="sonar-rm-card-header-right">
                            <mj-metric
                                Size="xs"
                                Density="xs"
                                [Value]="ErrorMessage || Summary.TotalCount === 0 ? null : Summary.NetDelta"
                                [Trend]="Summary.Trend"
                                [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                                [AriaLabel]="'Net delta ' + Summary.NetDelta"
                            />
                            <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">
                                @if (Summary.HasOverflow) {
                                    {{ Summary.ShowingCount }} of {{ Summary.TotalCount }}
                                } @else {
                                    {{ Summary.TotalCount }}
                                }
                            </mj-badge>
                        </div>
                    </div>

                    <div mjCardBody class="sonar-rm-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="sonar-widget-skeleton-list" role="status" aria-label="Loading score movers">
                                <div class="sonar-widget-skeleton-row"></div>
                                <div class="sonar-widget-skeleton-row"></div>
                                @if (!IsCompactSurface) {
                                    <div class="sonar-widget-skeleton-row"></div>
                                }
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="sonar-rm-error-wrap" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="sonar-rm-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="error" Variant="subtle" Size="xs" [Pill]="true">Error</mj-badge>
                                    </span>
                                </mj-row>
                                <div class="sonar-rm-error-actions">
                                    <button type="button" class="sonar-widget-btn" (click)="loadContent()">Retry</button>
                                </div>
                            </div>
                        } @else if (Summary.VisibleMovers.length === 0) {
                            <mj-row Density="sm" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-rm-state-text">
                                    Scores held steady — no non-zero shifts since the last recompute.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Steady</mj-badge>
                                </span>
                            </mj-row>
                        } @else {
                            <div class="sonar-rm-list">
                                @for (mover of Summary.VisibleMovers; track mover.ScoreId) {
                                    <mj-row
                                        class="sonar-rm-row"
                                        [attr.data-score-id]="mover.ScoreId"
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="mover.Tone"
                                        (AfterSelect)="OnOpenMover(mover)"
                                    >
                                        <span mjRowLeading aria-hidden="true">
                                            <mj-icon
                                                [Name]="mover.IconName"
                                                [Size]="IsCompactSurface ? 'sm' : 'md'"
                                                [Tone]="mover.Tone"
                                                [Decorative]="true"
                                            />
                                        </span>

                                        <div mjRowContent class="sonar-rm-row-content">
                                            <span class="sonar-rm-row-title">{{ mover.RecordLabel }}</span>
                                            <span class="sonar-rm-row-meta">
                                                <span>{{ mover.BandLabel }}</span>
                                                @if (!IsCompactSurface) {
                                                    <span>· {{ mover.ModelName }}</span>
                                                }
                                                <span>· {{ mover.ComputedAtLabel }}</span>
                                            </span>
                                        </div>

                                        <div mjRowTrailing class="sonar-rm-row-trailing">
                                            @if (mover.NormalizedScore !== null && !IsCompactSurface) {
                                                <mj-badge Tone="neutral" Variant="outline" Size="xs" [Pill]="true">
                                                    {{ mover.NormalizedScore }}
                                                </mj-badge>
                                            }
                                            <mj-badge
                                                [Tone]="mover.Tone"
                                                Variant="subtle"
                                                Size="xs"
                                                [Dot]="true"
                                                [Pill]="true"
                                            >
                                                {{ mover.DeltaLabel }}
                                            </mj-badge>
                                        </div>
                                    </mj-row>
                                }
                            </div>
                        }
                    </div>
                </mj-card>
            </div>
        </mj-surface>
    `,
    styles: [
        SONAR_WIDGET_SHARED_STYLES,
        `
            .sonar-rm-surface {
                width: 100%;
                height: 100%;
                min-width: 0;
            }

            .sonar-rm-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-3, 0.75rem);
                min-height: 0;
                width: 100%;
            }

            .sonar-widget-compact .sonar-rm-body {
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-rm-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-rm-kpi-grid-compact {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .sonar-rm-tile {
                min-width: 0;
            }

            .sonar-rm-list-card {
                width: 100%;
                min-width: 0;
            }

            .sonar-rm-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-rm-card-header-right {
                display: flex;
                align-items: center;
                gap: var(--mj-space-2, 0.5rem);
                flex-shrink: 0;
            }

            .sonar-rm-card-title {
                font-size: var(--mj-text-xs, 0.75rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-secondary);
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }

            .sonar-rm-card-body {
                min-height: 0;
            }

            .sonar-rm-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1-5, 0.375rem);
                max-height: 22rem;
                overflow-y: auto;
            }

            .sonar-rm-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .sonar-rm-row-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sonar-widget-compact .sonar-rm-row-title {
                font-size: var(--mj-text-xs, 0.75rem);
            }

            .sonar-rm-row-meta {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: var(--mj-space-1, 0.25rem);
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
                font-variant-numeric: tabular-nums;
            }

            .sonar-rm-row-trailing {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
                font-variant-numeric: tabular-nums;
            }

            .sonar-rm-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-rm-error-wrap {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-rm-error-actions {
                display: flex;
                justify-content: flex-end;
            }

            @media (max-width: 640px) {
                .sonar-rm-kpi-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .sonar-rm-kpi-grid > :last-child:nth-child(odd) {
                    grid-column: 1 / -1;
                }

                .sonar-rm-row-trailing {
                    flex-wrap: wrap;
                    justify-content: flex-end;
                }
            }

            @media (max-width: 340px) {
                .sonar-rm-kpi-grid,
                .sonar-rm-kpi-grid-compact {
                    grid-template-columns: minmax(0, 1fr);
                }
            }
        `,
    ],
})
export class SonarRecentMoversWidgetComponent extends BaseSonarWidgetComponent {
    /** Canonical discovery metadata used by `DiscoverCompiledWidgets` and catalog registries. */
    public static readonly WidgetDiscoveryMetadata: SonarWidgetDiscoveryMetadata =
        SONAR_RECENT_MOVERS_WIDGET_METADATA;

    @Input() public ModelID: string | null = null;
    @Input() public Direction: RecentMoversDirectionFilter = 'all';
    @Input() public MaxItems = DEFAULT_RECENT_MOVERS_MAX_ITEMS;

    public Summary: SonarRecentMoversSummary = ComputeRecentMoversSummary({
        scores: [],
        hasLoadedOnce: false,
    });

    private activeRequestId = 0;

    constructor() {
        super();
    }

    public get EffectiveModelId(): string | null {
        return this.readSettingString('modelId') ?? (this.ModelID?.trim() || null);
    }

    public get EffectiveDirection(): RecentMoversDirectionFilter {
        return normalizeDirection(this.readSettingString('direction') ?? this.Direction);
    }

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_RECENT_MOVERS_MAX_ITEMS, this.MaxItems, MAX_RECENT_MOVERS_CAP);
    }

    /** Loads biggest recent score drops and gains via batched `RunViews` (`ResultType: 'simple'`). */
    public override async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const provider = this.resolveProvider();
        const scopeModelId = this.EffectiveModelId;
        const direction = this.EffectiveDirection;
        const maxItems = this.EffectiveMaxItems;

        if (!provider) {
            this.Summary = ComputeRecentMoversSummary({
                scores: [],
                direction,
                maxItems,
                scopeModelId,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.ErrorMessage = null;
        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const baseParts: string[] = [];
            if (scopeModelId) {
                baseParts.push(`ScoreModelID = ${quoteUuidLiteral(scopeModelId)}`);
            }

            await SonarEngineBase.Instance.Config(false, provider.CurrentUser, provider);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!this.canReadEntity(provider, SONAR_ENTITY_SCORES, provider.CurrentUser)) {
                this.Summary = ComputeRecentMoversSummary({
                    scores: [],
                    direction,
                    maxItems,
                    scopeModelId,
                    hasLoadedOnce: true,
                });
                return;
            }

            const fetchLimit = Math.max(maxItems * 2, 20);
            const requests: RunViewParams[] = [];
            if (direction === 'all' || direction === 'fallers') {
                requests.push({
                    EntityName: SONAR_ENTITY_SCORES,
                    Fields: MOVER_SCORE_FIELDS,
                    ExtraFilter: [...baseParts, 'Delta < 0'].join(' AND '),
                    OrderBy: 'Delta ASC',
                    MaxRows: fetchLimit,
                    ResultType: 'simple',
                });
            }
            if (direction === 'all' || direction === 'risers') {
                requests.push({
                    EntityName: SONAR_ENTITY_SCORES,
                    Fields: MOVER_SCORE_FIELDS,
                    ExtraFilter: [...baseParts, 'Delta > 0'].join(' AND '),
                    OrderBy: 'Delta DESC',
                    MaxRows: fetchLimit,
                    ResultType: 'simple',
                });
            }

            const rv = RunView.FromMetadataProvider(provider);
            const results = await rv.RunViews<RecentMoverScoreRow>(requests, provider.CurrentUser);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            const scores: RecentMoverScoreRow[] = [];
            for (const res of results) {
                if (!res?.Success) {
                    throw new Error(res?.ErrorMessage || 'Unable to load recent Sonar score movers.');
                }
                if (Array.isArray(res.Results)) {
                    scores.push(...(res.Results as RecentMoverScoreRow[]));
                }
            }

            const { modelNamesById, bandsById } = this.buildTaxonomyLookups();
            const anchorNamesByRecordKey = await this.resolveAnchorNames(provider, scores);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            this.Summary = ComputeRecentMoversSummary({
                scores,
                direction,
                maxItems,
                scopeModelId,
                modelNamesById,
                bandsById,
                anchorNamesByRecordKey,
                hasLoadedOnce: true,
            });
            this.ErrorMessage = null;
        } catch (err) {
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }
            this.ErrorMessage = err instanceof Error ? err.message : 'Unable to load recent Sonar score movers.';
            this.Summary = ComputeRecentMoversSummary({
                scores: [],
                direction,
                maxItems,
                scopeModelId,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId && !this.isDestroyed) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Routes an upward open-record intent when the operator selects a mover row. */
    public OnOpenMover(mover: SonarRecentMoverItem): void {
        this.openEntityRecord(SONAR_ENTITY_SCORES, mover.ScoreId);
    }

    private buildTaxonomyLookups(): {
        modelNamesById: Map<string, string>;
        bandsById: Map<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'Label'>>;
    } {
        const modelNamesById = new Map<string, string>();
        for (const model of SonarEngineBase.Instance.ScoreModels) {
            modelNamesById.set(normalizeSonarUuid(model.ID), model.Name);
        }
        const bandsById = new Map<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'Label'>>();
        for (const band of SonarEngineBase.Instance.ScoreBands) {
            bandsById.set(normalizeSonarUuid(band.ID), {
                ID: band.ID,
                Label: band.Label,
            });
        }
        return { modelNamesById, bandsById };
    }

    private async resolveAnchorNames(
        provider: IMetadataProvider,
        scores: readonly RecentMoverScoreRow[],
    ): Promise<Map<string, string>> {
        const anchorNamesByRecordKey = new Map<string, string>();
        if (scores.length === 0) {
            return anchorNamesByRecordKey;
        }

        const providerEntities = Array.isArray(provider.Entities) ? provider.Entities : [];
        if (providerEntities.length === 0) {
            return anchorNamesByRecordKey;
        }

        try {
            const byEntityId = new Map<string, { recordIds: Set<string>; modelIds: Set<string> }>();
            for (const s of scores) {
                if (!s.AnchorEntityID || !s.AnchorRecordID) continue;
                const entry = byEntityId.get(s.AnchorEntityID) ?? {
                    recordIds: new Set<string>(),
                    modelIds: new Set<string>(),
                };
                entry.recordIds.add(s.AnchorRecordID);
                entry.modelIds.add(s.ScoreModelID);
                byEntityId.set(s.AnchorEntityID, entry);
            }

            const anchorRequests: RunViewParams[] = [];
            const requestMeta: Array<{
                pk: string;
                nameField: string | null;
                modelIds: Set<string>;
            }> = [];

            for (const [anchorEntityId, entry] of byEntityId) {
                const ent = providerEntities.find((e) => normalizeSonarUuid(e.ID) === normalizeSonarUuid(anchorEntityId));
                if (!ent || !this.canReadEntity(provider, ent.Name, provider.CurrentUser)) {
                    continue;
                }
                const pk = ent.PrimaryKeys[0]?.Name ?? 'ID';
                const nameField = ent.Fields.find((f) => f.IsNameField)?.Name ?? null;
                const cols = new Set(ent.Fields.map((f) => f.Name));
                const fields = [
                    ...new Set(
                        [pk, nameField, 'FirstName', 'LastName', 'Name', 'Email'].filter(
                            (c): c is string => typeof c === 'string' && c.length > 0 && cols.has(c),
                        ),
                    ),
                ];
                if (fields.length === 0) continue;

                const idsFilter = [...entry.recordIds].map((id) => quoteSqlString(id)).join(',');
                anchorRequests.push({
                    EntityName: ent.Name,
                    ExtraFilter: `${pk} IN (${idsFilter})`,
                    Fields: fields,
                    ResultType: 'simple',
                    MaxRows: 100,
                });
                requestMeta.push({ pk, nameField, modelIds: entry.modelIds });
            }

            if (anchorRequests.length === 0) {
                return anchorNamesByRecordKey;
            }

            const rv = RunView.FromMetadataProvider(provider);
            const anchorResults = await rv.RunViews<Record<string, string | number | null>>(
                anchorRequests,
                provider.CurrentUser,
            );
            anchorResults.forEach((res, idx) => {
                const meta = requestMeta[idx];
                if (!meta || !res?.Success || !Array.isArray(res.Results)) return;
                for (const row of res.Results) {
                    const rawPk = row[meta.pk];
                    if (rawPk == null) continue;
                    const recordId = String(rawPk);
                    const label = composeSonarAnchorDisplayName(row, meta.nameField, recordId);
                    for (const modelId of meta.modelIds) {
                        anchorNamesByRecordKey.set(buildRecordKey(modelId, recordId), label);
                    }
                }
            });
        } catch {
            // Optional enrichment must never fail the primary score-movers query.
        }

        return anchorNamesByRecordKey;
    }
}

/**
 * Tree-shaking retention hook ensuring `SonarRecentMoversWidget` remains registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadSonarRecentMoversWidget(): void {
    void SonarRecentMoversWidgetComponent;
}
