import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RunView } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseDashboardPart, BuildWidgetDiscoveryFromCompiledClass } from '@memberjunction/ng-dashboard-viewer';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardHeaderDirective,
    MJIconComponent,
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
    type mjBizAppsSonarScoreModelEntity,
    type mjBizAppsSonarScoreRecomputeRunEntity,
} from '@mj-biz-apps/sonar-entities';
import { SONAR_ENTITY_SCORE_RECOMPUTE_RUNS } from './sonar-signal-health-widget.component';
import {
    BaseSonarWidgetComponent,
    formatSonarRelativeTime,
    normalizeSonarUuid,
    parseSonarTimestampMs,
    SONAR_ENTITY_SCORE_MODELS,
    SONAR_SOURCE_APP,
    SONAR_WIDGET_SHARED_STYLES,
    type SonarPrimitiveTone,
    type SonarWidgetDiscoveryMetadata,
    type SonarWidgetSettingsSchema,
    type SonarWidgetSurface,
} from './sonar-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link SonarActiveModelsWidgetComponent}. */
export const SONAR_ACTIVE_MODELS_WIDGET_CLASS = 'SonarActiveModelsWidget';

/** Default and maximum row caps for the Scoring Models widget. */
export const DEFAULT_ACTIVE_MODELS_MAX_ITEMS = 8;
export const MAX_ACTIVE_MODELS_CAP = 25;

/** Host surface union including mobile alongside canonical MJ widget surfaces. */
export type SonarActiveModelsSurface = SonarWidgetSurface | 'mobile';

/** Supported host surfaces for {@link SonarActiveModelsWidgetComponent}. */
export const SONAR_ACTIVE_MODELS_SUPPORTED_SURFACES: readonly SonarActiveModelsSurface[] = [
    'home',
    'dashboard',
    'mobile',
    'tray',
];

const BASE_ACTIVE_MODELS_SURFACES: readonly SonarWidgetSurface[] = ['home', 'dashboard', 'tray'];

const COMPACT_MODEL_SURFACES: readonly string[] = [
    'desktop-widget',
    'tray',
    'companion',
    'mobile',
];

const MODEL_RUN_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'Status',
    'StartedAt',
    'CompletedAt',
    'RecordsScored',
    'BandTransitions',
    'DurationMs',
];

/** Projected score model row used by {@link ComputeActiveModelsSummary}. */
export type ActiveModelRow = Pick<
    mjBizAppsSonarScoreModelEntity,
    'ID' | 'Name' | 'Slug' | 'Status' | 'AnchorEntity' | 'CombineStrategy' | 'RecomputeMode'
>;

/** Projected recompute run row for latest-run enrichment. */
export type ActiveModelRecomputeRunRow = Pick<
    mjBizAppsSonarScoreRecomputeRunEntity,
    'ID' | 'ScoreModelID' | 'Status' | 'RecordsScored' | 'BandTransitions' | 'DurationMs'
> & {
    StartedAt?: Date | string | null;
    CompletedAt?: Date | string | null;
};

/** Icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
export type ActiveModelIconName = 'check' | 'alert-triangle' | 'info' | 'activity' | 'circle';

/** Presentation view model for one Sonar scoring model row. */
export interface SonarActiveModelItem {
    readonly ModelId: string;
    readonly Name: string;
    readonly Slug: string;
    readonly Status: mjBizAppsSonarScoreModelEntity['Status'];
    readonly AnchorEntityLabel: string;
    readonly SignalCount: number;
    readonly LatestRunStatus: mjBizAppsSonarScoreRecomputeRunEntity['Status'] | null;
    readonly LatestRecordsScored: number | null;
    readonly LastRunLabel: string;
    readonly Tone: SonarPrimitiveTone;
    readonly IconName: ActiveModelIconName;
    readonly BadgeLabel: string;
    readonly NeedsAttention: boolean;
}

/** Input accepted by {@link ComputeActiveModelsSummary}. */
export interface ActiveModelsComputationInput {
    readonly models: readonly ActiveModelRow[];
    readonly signalCountsByModelId?: ReadonlyMap<string, number>;
    readonly recomputeRuns?: readonly ActiveModelRecomputeRunRow[];
    readonly activeOnly?: boolean;
    readonly maxItems?: number;
    readonly hasLoadedOnce?: boolean;
    readonly nowMs?: number;
}

/** Deterministic summary view model rendered by {@link SonarActiveModelsWidgetComponent}. */
export interface SonarActiveModelsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly ActiveCount: number;
    readonly NonActiveCount: number;
    readonly TotalSignalsWired: number;
    readonly FailedRunCount: number;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly StatusTone: SonarPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleModels: readonly SonarActiveModelItem[];
}

/** Discovery metadata extending MJ's `WidgetDiscoveryMetadata` with Sonar catalog fields. */
export interface SonarActiveModelsWidgetDiscoveryMetadata
    extends Omit<SonarWidgetDiscoveryMetadata, 'SupportedSurfaces' | 'supportedSurfaces'> {
    readonly SupportedSurfaces: readonly SonarActiveModelsSurface[];
    readonly supportedSurfaces: readonly SonarActiveModelsSurface[];
}

const ACTIVE_MODELS_SETTINGS_SCHEMA: SonarWidgetSettingsSchema = {
    type: 'object',
    title: 'Scoring Models Settings',
    properties: {
        activeOnly: {
            type: 'boolean',
            title: 'Active Models Only',
            description: 'Show only Active scoring models and hide Draft, Paused, or Archived models.',
            default: false,
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Models',
            description: 'Maximum number of scoring models displayed in the list.',
            minimum: 1,
            maximum: MAX_ACTIVE_MODELS_CAP,
            default: DEFAULT_ACTIVE_MODELS_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_ACTIVE_MODELS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    SONAR_ACTIVE_MODELS_WIDGET_CLASS,
    {
        Name: SONAR_ACTIVE_MODELS_WIDGET_CLASS,
        Title: 'Scoring Models',
        Description:
            'Overview of Sonar scoring models, lifecycle statuses, signal counts, and latest recompute run health.',
        Icon: 'fa-solid fa-sliders',
        SupportedSurfaces: BASE_ACTIVE_MODELS_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'activeOnly',
                type: 'boolean',
                required: false,
                defaultValue: false,
                description: 'Show only Active scoring models.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_ACTIVE_MODELS_MAX_ITEMS,
                description: 'Maximum number of model rows rendered in the widget.',
            },
        ],
        SettingsSchema: ACTIVE_MODELS_SETTINGS_SCHEMA,
    },
);

/** Canonical widget discovery metadata descriptor for {@link SonarActiveModelsWidgetComponent}. */
export const SONAR_ACTIVE_MODELS_WIDGET_METADATA: SonarActiveModelsWidgetDiscoveryMetadata = {
    ...BASE_ACTIVE_MODELS_DISCOVERY,
    SupportedSurfaces: SONAR_ACTIVE_MODELS_SUPPORTED_SURFACES,
    id: SONAR_ACTIVE_MODELS_WIDGET_CLASS,
    title: 'Scoring Models',
    description:
        'Overview of Sonar scoring models, lifecycle statuses, signal counts, and latest recompute run health.',
    category: 'Models & Governance',
    icon: 'fa-solid fa-sliders',
    sourceApp: SONAR_SOURCE_APP,
    kind: 'compiled-angular',
    classRegistrationKey: SONAR_ACTIVE_MODELS_WIDGET_CLASS,
    supportedSurfaces: SONAR_ACTIVE_MODELS_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
};

function buildLatestRunsByModel(
    runs: readonly ActiveModelRecomputeRunRow[] | undefined,
): Map<string, ActiveModelRecomputeRunRow> {
    const latest = new Map<string, { ms: number; row: ActiveModelRecomputeRunRow }>();
    if (!runs) {
        return new Map();
    }
    for (const row of runs) {
        const key = normalizeSonarUuid(row.ScoreModelID);
        if (!key) continue;
        const ms = parseSonarTimestampMs(row.CompletedAt ?? row.StartedAt);
        const existing = latest.get(key);
        if (!existing || ms > existing.ms) {
            latest.set(key, { ms, row });
        }
    }
    const result = new Map<string, ActiveModelRecomputeRunRow>();
    for (const [key, entry] of latest) {
        result.set(key, entry.row);
    }
    return result;
}

function classifyModelVisual(
    status: mjBizAppsSonarScoreModelEntity['Status'],
    latestRun: ActiveModelRecomputeRunRow | undefined,
): {
    tone: SonarPrimitiveTone;
    iconName: ActiveModelIconName;
    badgeLabel: string;
    needsAttention: boolean;
    rank: number;
} {
    if (status === 'Active' && latestRun?.Status === 'Failed') {
        return { tone: 'error', iconName: 'alert-triangle', badgeLabel: 'Run Failed', needsAttention: true, rank: 0 };
    }
    if (status === 'Active' && latestRun?.Status === 'PartialSuccess') {
        return { tone: 'warning', iconName: 'alert-triangle', badgeLabel: 'Partial Run', needsAttention: true, rank: 1 };
    }
    if (status === 'Active' && latestRun?.Status === 'Running') {
        return { tone: 'info', iconName: 'activity', badgeLabel: 'Running', needsAttention: false, rank: 2 };
    }
    if (status === 'Active') {
        return { tone: 'success', iconName: 'check', badgeLabel: 'Active', needsAttention: false, rank: 3 };
    }
    if (status === 'Paused') {
        return { tone: 'warning', iconName: 'info', badgeLabel: 'Paused', needsAttention: false, rank: 4 };
    }
    if (status === 'Draft') {
        return { tone: 'neutral', iconName: 'info', badgeLabel: 'Draft', needsAttention: false, rank: 5 };
    }
    return { tone: 'neutral', iconName: 'circle', badgeLabel: 'Archived', needsAttention: false, rank: 6 };
}

/**
 * Pure deterministic summary computation for {@link SonarActiveModelsWidgetComponent}.
 */
export function ComputeActiveModelsSummary(
    input: ActiveModelsComputationInput,
): SonarActiveModelsSummary {
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_ACTIVE_MODELS_CAP)
            : DEFAULT_ACTIVE_MODELS_MAX_ITEMS;
    const activeOnly = input.activeOnly === true;
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

    const latestRunsByModel = buildLatestRunsByModel(input.recomputeRuns);

    let activeCount = 0;
    let nonActiveCount = 0;
    let totalSignalsWired = 0;
    let failedRunCount = 0;

    const evaluated: Array<{ item: SonarActiveModelItem; rank: number }> = [];

    for (const model of input.models) {
        const modelKey = normalizeSonarUuid(model.ID);
        const signalCount = input.signalCountsByModelId?.get(modelKey) ?? 0;
        const latestRun = latestRunsByModel.get(modelKey);
        totalSignalsWired += signalCount;

        if (model.Status === 'Active') {
            activeCount += 1;
            if (latestRun?.Status === 'Failed') {
                failedRunCount += 1;
            }
        } else {
            nonActiveCount += 1;
            if (activeOnly) {
                continue;
            }
        }

        const visual = classifyModelVisual(model.Status, latestRun);
        const runMs = parseSonarTimestampMs(latestRun?.CompletedAt ?? latestRun?.StartedAt);
        const lastRunLabel = latestRun ? formatSonarRelativeTime(runMs, nowMs) : 'No runs';

        evaluated.push({
            rank: visual.rank,
            item: {
                ModelId: model.ID,
                Name: model.Name,
                Slug: model.Slug,
                Status: model.Status,
                AnchorEntityLabel: model.AnchorEntity?.trim() || 'Anchor',
                SignalCount: signalCount,
                LatestRunStatus: latestRun?.Status ?? null,
                LatestRecordsScored: latestRun?.RecordsScored ?? null,
                LastRunLabel: lastRunLabel,
                Tone: visual.tone,
                IconName: visual.iconName,
                BadgeLabel: visual.badgeLabel,
                NeedsAttention: visual.needsAttention,
            },
        });
    }

    evaluated.sort((a, b) => a.rank - b.rank || a.item.Name.localeCompare(b.item.Name));
    const visibleModels = evaluated.slice(0, maxItems).map((entry) => entry.item);
    const showingCount = visibleModels.length;
    const hasOverflow = evaluated.length > showingCount;

    let statusTone: SonarPrimitiveTone = 'neutral';
    let statusLabel = 'No models';
    if (input.models.length > 0) {
        if (failedRunCount > 0) {
            statusTone = 'error';
            statusLabel = `${failedRunCount} failed`;
        } else if (activeCount > 0) {
            statusTone = 'success';
            statusLabel = `${activeCount} active`;
        } else {
            statusTone = 'warning';
            statusLabel = 'None active';
        }
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: input.models.length,
        ActiveCount: activeCount,
        NonActiveCount: nonActiveCount,
        TotalSignalsWired: totalSignalsWired,
        FailedRunCount: failedRunCount,
        ShowingCount: showingCount,
        HasOverflow: hasOverflow,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleModels: visibleModels,
    };
}

/**
 * Compiled Angular dashboard widget summarizing Sonar scoring models across
 * `home`, `dashboard`, `mobile`, and `tray` surfaces, composed strictly from
 * `@memberjunction/ui-primitives-core/angular`.
 */
@RegisterClass(BaseDashboardPart, SONAR_ACTIVE_MODELS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'sonar-active-models-widget',
    imports: [
        MJSurfaceComponent,
        MJSurfaceHeaderDirective,
        MJSurfaceBodyDirective,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJStatTileComponent,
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
            class="sonar-am-surface"
            [class.sonar-widget-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Scoring Models"
        >
            <header mjSurfaceHeader class="sonar-widget-header">
                <div class="sonar-widget-title-group">
                    <div class="sonar-widget-title-row">
                        <i class="fa-solid fa-sliders sonar-widget-title-icon" aria-hidden="true"></i>
                        <h3 class="sonar-widget-title">Scoring Models</h3>
                        @if ((!IsLoading || Summary.HasLoadedOnce) && !ErrorMessage) {
                            <mj-badge
                                [Tone]="Summary.StatusTone"
                                Variant="subtle"
                                [Size]="IsCompactSurface ? 'xs' : 'sm'"
                                [Pill]="true"
                                [Dot]="Summary.FailedRunCount > 0"
                                [AriaLabel]="Summary.StatusLabel"
                            >
                                {{ Summary.ActiveCount }}
                            </mj-badge>
                        }
                    </div>
                    @if (!IsCompactSurface) {
                        <span class="sonar-widget-subtitle">
                            Model lifecycle status, signals wired &amp; latest recompute health
                        </span>
                    }
                </div>

                <div class="sonar-widget-header-actions">
                    <button
                        type="button"
                        class="sonar-widget-icon-btn"
                        [disabled]="IsLoading"
                        (click)="loadContent()"
                        aria-label="Refresh Scoring Models"
                        title="Refresh"
                    >
                        <i class="fa-solid fa-rotate-right" [class.fa-spin]="IsLoading" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <div mjSurfaceBody class="sonar-am-body">
                <div class="sonar-am-kpi-grid" [class.sonar-am-kpi-grid-compact]="IsCompactSurface">
                    <mj-stat-tile
                        class="sonar-am-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        Label="Active"
                        [Value]="ErrorMessage ? '—' : Summary.ActiveCount"
                        [BadgeText]="ErrorMessage ? 'Unavailable' : Summary.StatusLabel"
                        [BadgeTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        BadgeVariant="subtle"
                        IconName="layers"
                        [IconTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        [AriaLabel]="ErrorMessage ? 'Active models unavailable' : 'Active models: ' + Summary.ActiveCount"
                    />
                    <mj-stat-tile
                        class="sonar-am-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="Summary.FailedRunCount > 0 ? 'error' : 'neutral'"
                        Label="Draft / Paused"
                        [Value]="Summary.NonActiveCount"
                        [IconName]="IsCompactSurface ? null : 'info'"
                        [IconTone]="Summary.NonActiveCount > 0 ? 'warning' : 'neutral'"
                        [AriaLabel]="'Non-active models: ' + Summary.NonActiveCount"
                    />
                    @if (!IsCompactSurface) {
                        <mj-stat-tile
                            class="sonar-am-tile"
                            Level="elevated"
                            Elevation="sm"
                            Size="sm"
                            Tone="neutral"
                            Label="Signals Wired"
                            [Value]="Summary.TotalSignalsWired"
                            IconName="activity"
                            IconTone="neutral"
                            [AriaLabel]="'Total signals wired: ' + Summary.TotalSignalsWired"
                        />
                    }
                </div>

                <mj-card
                    class="sonar-am-list-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    Gap="sm"
                    AriaLabel="Scoring models list"
                >
                    <div mjCardHeader class="sonar-am-card-header">
                        <span class="sonar-am-card-title">Model Inventory</span>
                        <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">
                            @if (Summary.HasOverflow) {
                                {{ Summary.ShowingCount }} of {{ Summary.TotalCount }}
                            } @else {
                                {{ Summary.TotalCount }}
                            }
                        </mj-badge>
                    </div>

                    <div mjCardBody class="sonar-am-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="sonar-widget-skeleton-list" role="status" aria-label="Loading scoring models">
                                <div class="sonar-widget-skeleton-row"></div>
                                <div class="sonar-widget-skeleton-row"></div>
                                @if (!IsCompactSurface) {
                                    <div class="sonar-widget-skeleton-row"></div>
                                }
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="sonar-am-error-wrap" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="sonar-am-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="error" Variant="subtle" Size="xs" [Pill]="true">Error</mj-badge>
                                    </span>
                                </mj-row>
                                <div class="sonar-am-error-actions">
                                    <button type="button" class="sonar-widget-btn" (click)="loadContent()">Retry</button>
                                </div>
                            </div>
                        } @else if (Summary.VisibleModels.length === 0) {
                            <mj-row Density="sm" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-am-state-text">
                                    No scoring models match the current filter.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Empty</mj-badge>
                                </span>
                            </mj-row>
                        } @else {
                            <div class="sonar-am-list">
                                @for (model of Summary.VisibleModels; track model.ModelId) {
                                    <mj-row
                                        class="sonar-am-row"
                                        [attr.data-model-id]="model.ModelId"
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="model.Tone"
                                        (AfterSelect)="OnOpenModel(model)"
                                    >
                                        <span mjRowLeading aria-hidden="true">
                                            <mj-icon
                                                [Name]="model.IconName"
                                                [Size]="IsCompactSurface ? 'sm' : 'md'"
                                                [Tone]="model.Tone"
                                                [Decorative]="true"
                                            />
                                        </span>

                                        <div mjRowContent class="sonar-am-row-content">
                                            <span class="sonar-am-row-title">{{ model.Name }}</span>
                                            <span class="sonar-am-row-meta">
                                                <span>{{ model.AnchorEntityLabel }}</span>
                                                @if (!IsCompactSurface) {
                                                    <span>· {{ model.SignalCount }} signal{{ model.SignalCount === 1 ? '' : 's' }}</span>
                                                }
                                                <span>· {{ model.LastRunLabel }}</span>
                                            </span>
                                        </div>

                                        <div mjRowTrailing class="sonar-am-row-trailing">
                                            @if (model.LatestRecordsScored !== null && !IsCompactSurface) {
                                                <mj-badge Tone="neutral" Variant="outline" Size="xs" [Pill]="true">
                                                    {{ model.LatestRecordsScored }} scored
                                                </mj-badge>
                                            }
                                            <mj-badge
                                                [Tone]="model.Tone"
                                                Variant="subtle"
                                                Size="xs"
                                                [Dot]="model.NeedsAttention || model.Status === 'Active'"
                                                [Pill]="true"
                                            >
                                                {{ model.BadgeLabel }}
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
            .sonar-am-surface {
                width: 100%;
                height: 100%;
                min-width: 0;
            }

            .sonar-am-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-3, 0.75rem);
                min-height: 0;
                width: 100%;
            }

            .sonar-widget-compact .sonar-am-body {
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-am-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-am-kpi-grid-compact {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .sonar-am-tile {
                min-width: 0;
            }

            .sonar-am-list-card {
                width: 100%;
                min-width: 0;
            }

            .sonar-am-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-am-card-title {
                font-size: var(--mj-text-xs, 0.75rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-secondary);
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }

            .sonar-am-card-body {
                min-height: 0;
            }

            .sonar-am-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1-5, 0.375rem);
                max-height: 22rem;
                overflow-y: auto;
            }

            .sonar-am-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .sonar-am-row-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sonar-widget-compact .sonar-am-row-title {
                font-size: var(--mj-text-xs, 0.75rem);
            }

            .sonar-am-row-meta {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: var(--mj-space-1, 0.25rem);
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
                font-variant-numeric: tabular-nums;
            }

            .sonar-am-row-trailing {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
            }

            .sonar-am-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-am-error-wrap {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-am-error-actions {
                display: flex;
                justify-content: flex-end;
            }

            @media (max-width: 640px) {
                .sonar-am-kpi-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .sonar-am-kpi-grid > :last-child:nth-child(odd) {
                    grid-column: 1 / -1;
                }

                .sonar-am-row-trailing {
                    flex-wrap: wrap;
                    justify-content: flex-end;
                }
            }

            @media (max-width: 340px) {
                .sonar-am-kpi-grid,
                .sonar-am-kpi-grid-compact {
                    grid-template-columns: minmax(0, 1fr);
                }
            }
        `,
    ],
})
export class SonarActiveModelsWidgetComponent extends BaseSonarWidgetComponent {
    /** Canonical discovery metadata used by `DiscoverCompiledWidgets` and catalog registries. */
    public static readonly WidgetDiscoveryMetadata: SonarActiveModelsWidgetDiscoveryMetadata =
        SONAR_ACTIVE_MODELS_WIDGET_METADATA;

    @Input() public ActiveOnly = false;
    @Input() public MaxItems = DEFAULT_ACTIVE_MODELS_MAX_ITEMS;

    public Summary: SonarActiveModelsSummary = ComputeActiveModelsSummary({
        models: [],
        hasLoadedOnce: false,
    });

    private activeRequestId = 0;

    constructor() {
        super();
    }

    /** True on compact surfaces (`mobile`, `tray`, `desktop-widget`, `companion`, `sm`, or `hostContext.isCompact`). */
    public override get IsCompactSurface(): boolean {
        return super.IsCompactSurface || COMPACT_MODEL_SURFACES.includes(this.surface);
    }

    public get EffectiveActiveOnly(): boolean {
        return this.readSettingBoolean('activeOnly', this.ActiveOnly);
    }

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_ACTIVE_MODELS_MAX_ITEMS, this.MaxItems, MAX_ACTIVE_MODELS_CAP);
    }

    /** Loads Sonar models from `SonarEngineBase` and latest recompute runs via `RunViews` (`ResultType: 'simple'`). */
    public override async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const provider = this.resolveProvider();
        const activeOnly = this.EffectiveActiveOnly;
        const maxItems = this.EffectiveMaxItems;

        if (!provider) {
            this.Summary = ComputeActiveModelsSummary({
                models: [],
                activeOnly,
                maxItems,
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
            await SonarEngineBase.Instance.Config(false, provider.CurrentUser, provider);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!this.canReadEntity(provider, SONAR_ENTITY_SCORE_MODELS, provider.CurrentUser)) {
                this.Summary = ComputeActiveModelsSummary({
                    models: [],
                    activeOnly,
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            const models: ActiveModelRow[] = SonarEngineBase.Instance.ScoreModels.map((model) => ({
                ID: model.ID,
                Name: model.Name,
                Slug: model.Slug,
                Status: model.Status,
                AnchorEntity: model.AnchorEntity,
                CombineStrategy: model.CombineStrategy,
                RecomputeMode: model.RecomputeMode,
            }));

            const signalCountsByModelId = new Map<string, number>();
            const modelFactors = Array.isArray(SonarEngineBase.Instance.ModelFactors)
                ? SonarEngineBase.Instance.ModelFactors
                : [];
            for (const mf of modelFactors) {
                const key = normalizeSonarUuid(mf.ScoreModelID);
                if (!key) continue;
                signalCountsByModelId.set(key, (signalCountsByModelId.get(key) ?? 0) + 1);
            }

            let recomputeRuns: ActiveModelRecomputeRunRow[] = [];
            if (
                models.length > 0 &&
                this.canReadEntity(provider, SONAR_ENTITY_SCORE_RECOMPUTE_RUNS, provider.CurrentUser)
            ) {
                const rv = RunView.FromMetadataProvider(provider);
                const [runsRes] = await rv.RunViews<ActiveModelRecomputeRunRow>(
                    [
                        {
                            EntityName: SONAR_ENTITY_SCORE_RECOMPUTE_RUNS,
                            Fields: MODEL_RUN_FIELDS,
                            OrderBy: 'StartedAt DESC',
                            MaxRows: 100,
                            ResultType: 'simple',
                        },
                    ],
                    provider.CurrentUser,
                );
                if (requestId !== this.activeRequestId || this.isDestroyed) {
                    return;
                }
                if (runsRes?.Success && Array.isArray(runsRes.Results)) {
                    recomputeRuns = runsRes.Results as ActiveModelRecomputeRunRow[];
                }
            }

            this.Summary = ComputeActiveModelsSummary({
                models,
                signalCountsByModelId,
                recomputeRuns,
                activeOnly,
                maxItems,
                hasLoadedOnce: true,
            });
            this.ErrorMessage = null;
        } catch (err) {
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }
            this.ErrorMessage = err instanceof Error ? err.message : 'Unable to load Sonar scoring models.';
            this.Summary = ComputeActiveModelsSummary({
                models: [],
                activeOnly,
                maxItems,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId && !this.isDestroyed) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Routes an upward open-record intent when the operator selects a model row. */
    public OnOpenModel(model: SonarActiveModelItem): void {
        this.openEntityRecord(SONAR_ENTITY_SCORE_MODELS, model.ModelId);
    }
}

/**
 * Tree-shaking retention hook ensuring `SonarActiveModelsWidget` remains registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadSonarActiveModelsWidget(): void {
    void SonarActiveModelsWidgetComponent;
}
