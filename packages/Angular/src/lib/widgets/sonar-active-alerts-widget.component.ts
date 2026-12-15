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
    type mjBizAppsSonarScoreBandTransitionEntity,
    type mjBizAppsSonarScoreEntity,
} from '@mj-biz-apps/sonar-entities';
import {
    BaseSonarWidgetComponent,
    quoteSqlString,
    quoteUuidLiteral,
    SONAR_ENTITY_SCORE_BAND_TRANSITIONS,
    SONAR_ENTITY_SCORES,
    SONAR_SOURCE_APP,
    SONAR_WIDGET_SHARED_STYLES,
    type SonarPrimitiveTone,
    type SonarWidgetDiscoveryMetadata,
    type SonarWidgetSettingsSchema,
    type SonarWidgetSurface,
} from './sonar-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link SonarActiveAlertsWidgetComponent}. */
export const SONAR_ACTIVE_ALERTS_WIDGET_CLASS = 'SonarActiveAlertsWidget';

/** Default and maximum row caps for the Active Alerts widget. */
export const DEFAULT_ACTIVE_ALERTS_MAX_ITEMS = 8;
export const MAX_ACTIVE_ALERTS_CAP = 25;

/** Supported host surfaces for {@link SonarActiveAlertsWidgetComponent}. */
export const SONAR_ACTIVE_ALERTS_SUPPORTED_SURFACES: readonly SonarWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const TRANSITION_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'AnchorRecordID',
    'FromBandID',
    'ToBandID',
    'Direction',
    'OccurredAt',
    'Handled',
    'ScoreModel',
];

const SCORE_ENRICHMENT_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'AnchorEntityID',
    'AnchorRecordID',
    'NormalizedScore',
    'Delta',
];

/** Projected simple-object row for `MJ_BizApps_Sonar: Score Band Transitions`. */
export type ScoreBandTransitionRow = Pick<
    mjBizAppsSonarScoreBandTransitionEntity,
    'ID' | 'ScoreModelID' | 'AnchorRecordID' | 'FromBandID' | 'ToBandID' | 'Direction' | 'Handled'
> & {
    OccurredAt: Date | string;
    ScoreModel?: string | null;
};

/** Projected simple-object row for `MJ_BizApps_Sonar: Scores` enrichment. */
export type AlertScoreSnapshotRow = Pick<
    mjBizAppsSonarScoreEntity,
    'ID' | 'ScoreModelID' | 'AnchorEntityID' | 'AnchorRecordID' | 'NormalizedScore' | 'Delta'
>;

/** Severity classification for an active Sonar band-transition alert. */
export type ActiveAlertSeverity = 'critical' | 'warning' | 'info';

/** Icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
export type ActiveAlertIconName = 'alert-triangle' | 'arrow-down' | 'arrow-up' | 'check' | 'info';

/** Presentation view model for one unhandled Sonar band-transition alert row. */
export interface SonarActiveAlertItem {
    readonly TransitionId: string;
    readonly ScoreId: string | null;
    readonly ScoreModelId: string;
    readonly ModelName: string;
    readonly AnchorRecordId: string;
    readonly RecordLabel: string;
    readonly FromBandLabel: string;
    readonly ToBandLabel: string;
    readonly TransitionLabel: string;
    readonly Direction: mjBizAppsSonarScoreBandTransitionEntity['Direction'];
    readonly Severity: ActiveAlertSeverity;
    readonly SeverityLabel: string;
    readonly Tone: SonarPrimitiveTone;
    readonly IconName: ActiveAlertIconName;
    readonly NormalizedScore: number | null;
    readonly DeltaLabel: string | null;
    readonly OccurredAtIso: string;
    readonly OccurredAtLabel: string;
}

/** Input accepted by {@link ComputeActiveAlertsSummary}. */
export interface ActiveAlertsComputationInput {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readonly transitions: readonly ScoreBandTransitionRow[];
    readonly maxItems?: number;
    readonly includeImproving?: boolean;
    readonly scopeModelId?: string | null;
    readonly modelNamesById?: ReadonlyMap<string, string>;
    readonly bandsById?: ReadonlyMap<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>>;
    readonly maxSeverityByBandSetId?: ReadonlyMap<string, number>;
    readonly scoresByModelAndRecord?: ReadonlyMap<string, AlertScoreSnapshotRow>;
    readonly anchorNamesByRecordKey?: ReadonlyMap<string, string>;
    readonly hasLoadedOnce?: boolean;
    readonly nowMs?: number;
}

/** Deterministic summary view model rendered by {@link SonarActiveAlertsWidgetComponent}. */
export interface SonarActiveAlertsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly CriticalCount: number;
    readonly WorseningCount: number;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly StatusTone: SonarPrimitiveTone;
    readonly StatusLabel: string;
    readonly ScopeLabel: string | null;
    readonly VisibleAlerts: readonly SonarActiveAlertItem[];
}

const ACTIVE_ALERTS_SETTINGS_SCHEMA: SonarWidgetSettingsSchema = {
    type: 'object',
    title: 'Active Alerts Settings',
    properties: {
        modelId: {
            type: 'string',
            title: 'Score Model ID',
            description: 'Optional Score Model UUID to scope alerts to a single model.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Alerts',
            description: 'Maximum number of unhandled alerts displayed in the list.',
            minimum: 1,
            maximum: MAX_ACTIVE_ALERTS_CAP,
            default: DEFAULT_ACTIVE_ALERTS_MAX_ITEMS,
        },
        includeImproving: {
            type: 'boolean',
            title: 'Include Improving Transitions',
            description: 'Include unhandled improving band transitions alongside worsening alerts.',
            default: false,
        },
    },
    additionalProperties: false,
};

const BASE_ACTIVE_ALERTS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
    {
        Name: SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
        Title: 'Active Alerts',
        Description:
            'Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.',
        Icon: 'fa-solid fa-bell',
        SupportedSurfaces: SONAR_ACTIVE_ALERTS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'modelId',
                type: 'string',
                required: false,
                description: 'Optional Score Model UUID to scope active alerts to one model.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_ACTIVE_ALERTS_MAX_ITEMS,
                description: 'Maximum number of alert rows rendered in the widget.',
            },
            {
                name: 'includeImproving',
                type: 'boolean',
                required: false,
                defaultValue: false,
                description: 'Include unhandled improving band transitions alongside worsening alerts.',
            },
        ],
        SettingsSchema: ACTIVE_ALERTS_SETTINGS_SCHEMA,
    },
);

/** Canonical widget discovery metadata descriptor for {@link SonarActiveAlertsWidgetComponent}. */
export const SONAR_ACTIVE_ALERTS_WIDGET_METADATA: SonarWidgetDiscoveryMetadata = {
    ...BASE_ACTIVE_ALERTS_DISCOVERY,
    id: SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
    title: 'Active Alerts',
    description:
        'Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.',
    category: 'Alerts & Monitoring',
    icon: 'fa-solid fa-bell',
    sourceApp: SONAR_SOURCE_APP,
    kind: 'compiled-angular',
    classRegistrationKey: SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
    supportedSurfaces: SONAR_ACTIVE_ALERTS_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
};

function normalizeUuid(value: string | null | undefined): string {
    return value ? value.trim().toLowerCase() : '';
}

function buildCompositeKey(modelId: string, anchorRecordId: string): string {
    return `${normalizeUuid(modelId)}::${anchorRecordId.trim()}`;
}

function parseOccurredTimestamp(raw: Date | string | null | undefined): number {
    if (raw instanceof Date) {
        const ms = raw.getTime();
        return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
        const parsed = new Date(raw).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

function formatRelativeTime(occurredMs: number, nowMs: number): string {
    if (occurredMs <= 0) {
        return 'Recently';
    }
    const diffMs = Math.max(0, nowMs - occurredMs);
    const diffMinutes = Math.floor(diffMs / 60_000);
    if (diffMinutes < 1) {
        return 'Just now';
    }
    if (diffMinutes < 60) {
        return `${diffMinutes}m ago`;
    }
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) {
        return `${diffHours}h ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) {
        return `${diffDays}d ago`;
    }
    return new Date(occurredMs).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

function formatSignedDelta(delta: number | null | undefined): string | null {
    if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) {
        return null;
    }
    const rounded = Math.round(delta);
    return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function classifyAlertSeverity(
    direction: mjBizAppsSonarScoreBandTransitionEntity['Direction'],
    toBand: Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'> | undefined,
    maxSeverityByBandSetId: ReadonlyMap<string, number> | undefined,
): {
    severity: ActiveAlertSeverity;
    label: string;
    tone: SonarPrimitiveTone;
    iconName: ActiveAlertIconName;
} {
    if (direction === 'Improving') {
        return {
            severity: 'info',
            label: 'Improving',
            tone: 'info',
            iconName: 'arrow-up',
        };
    }

    const labelLower = toBand?.Label?.toLowerCase() ?? '';
    const maxSetSeverity = toBand ? maxSeverityByBandSetId?.get(normalizeUuid(toBand.BandSetID)) : undefined;
    const isHighestBand =
        toBand != null && maxSetSeverity != null && maxSetSeverity > 0 && toBand.Severity >= maxSetSeverity;

    if (labelLower.includes('critical') || isHighestBand) {
        return {
            severity: 'critical',
            label: 'Critical',
            tone: 'error',
            iconName: 'alert-triangle',
        };
    }

    return {
        severity: 'warning',
        label: 'Worsening',
        tone: 'warning',
        iconName: 'arrow-down',
    };
}

/**
 * Pure deterministic summary computation for {@link SonarActiveAlertsWidgetComponent}.
 * Filters unhandled transitions, classifies severity against band metadata, computes KPI
 * counters, and slices visible items to the configured cap.
 */
export function ComputeActiveAlertsSummary(input: ActiveAlertsComputationInput): SonarActiveAlertsSummary {
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_ACTIVE_ALERTS_CAP)
            : DEFAULT_ACTIVE_ALERTS_MAX_ITEMS;
    const includeImproving = input.includeImproving === true;
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const scopeModelIdNorm = normalizeUuid(input.scopeModelId);

    const eligible = input.transitions
        .filter((row) => !row.Handled)
        .filter((row) => !scopeModelIdNorm || normalizeUuid(row.ScoreModelID) === scopeModelIdNorm)
        .filter((row) => includeImproving || row.Direction !== 'Improving')
        .map((row) => ({ row, occurredMs: parseOccurredTimestamp(row.OccurredAt) }))
        .sort((a, b) => b.occurredMs - a.occurredMs);

    const items: SonarActiveAlertItem[] = [];
    let criticalCount = 0;
    let worseningCount = 0;

    for (const { row, occurredMs } of eligible) {
        const fromBand = row.FromBandID ? input.bandsById?.get(normalizeUuid(row.FromBandID)) : undefined;
        const toBand = row.ToBandID ? input.bandsById?.get(normalizeUuid(row.ToBandID)) : undefined;
        const visual = classifyAlertSeverity(row.Direction, toBand, input.maxSeverityByBandSetId);

        if (visual.severity === 'critical') {
            criticalCount++;
        }
        if (row.Direction !== 'Improving') {
            worseningCount++;
        }

        const key = buildCompositeKey(row.ScoreModelID, row.AnchorRecordID);
        const snapshot = input.scoresByModelAndRecord?.get(key);
        const modelName =
            input.modelNamesById?.get(normalizeUuid(row.ScoreModelID)) ??
            row.ScoreModel?.trim() ??
            'Scoring Model';
        const recordLabel = input.anchorNamesByRecordKey?.get(key) ?? row.AnchorRecordID;
        const fromLabel = fromBand?.Label ?? 'Unbanded';
        const toLabel = toBand?.Label ?? 'Unbanded';
        const transitionLabel = fromBand ? `${fromLabel} -> ${toLabel}` : `Entered ${toLabel}`;

        items.push({
            TransitionId: row.ID,
            ScoreId: snapshot?.ID ?? null,
            ScoreModelId: row.ScoreModelID,
            ModelName: modelName,
            AnchorRecordId: row.AnchorRecordID,
            RecordLabel: recordLabel,
            FromBandLabel: fromLabel,
            ToBandLabel: toLabel,
            TransitionLabel: transitionLabel,
            Direction: row.Direction,
            Severity: visual.severity,
            SeverityLabel: visual.label,
            Tone: visual.tone,
            IconName: visual.iconName,
            NormalizedScore:
                snapshot?.NormalizedScore != null && Number.isFinite(snapshot.NormalizedScore)
                    ? Math.round(snapshot.NormalizedScore)
                    : null,
            DeltaLabel: formatSignedDelta(snapshot?.Delta),
            OccurredAtIso: occurredMs > 0 ? new Date(occurredMs).toISOString() : '',
            OccurredAtLabel: formatRelativeTime(occurredMs, nowMs),
        });
    }

    const totalCount = items.length;
    const visibleAlerts = items.slice(0, maxItems);
    const showingCount = visibleAlerts.length;
    const hasOverflow = totalCount > showingCount;

    let statusTone: SonarPrimitiveTone = 'success';
    let statusLabel = 'All clear';
    if (criticalCount > 0) {
        statusTone = 'error';
        statusLabel = `${criticalCount} critical`;
    } else if (totalCount > 0) {
        statusTone = 'warning';
        statusLabel = `${totalCount} active`;
    }

    const scopeLabel =
        scopeModelIdNorm && input.modelNamesById?.get(scopeModelIdNorm)
            ? input.modelNamesById.get(scopeModelIdNorm) ?? null
            : null;

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: totalCount,
        CriticalCount: criticalCount,
        WorseningCount: worseningCount,
        ShowingCount: showingCount,
        HasOverflow: hasOverflow,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        ScopeLabel: scopeLabel,
        VisibleAlerts: visibleAlerts,
    };
}

/**
 * Compiled Angular dashboard widget presenting unhandled Sonar band-transition alerts across
 * `home`, `dashboard`, and `desktop-widget` surfaces, composed exclusively from
 * `@memberjunction/ui-primitives-core/angular`.
 */
@RegisterClass(BaseDashboardPart, SONAR_ACTIVE_ALERTS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'sonar-active-alerts-widget',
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
            class="sonar-aw-surface"
            [class.sonar-widget-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Active Alerts"
        >
            <header mjSurfaceHeader class="sonar-widget-header">
                <div class="sonar-widget-title-group">
                    <div class="sonar-widget-title-row">
                        <i class="fa-solid fa-bell sonar-widget-title-icon" aria-hidden="true"></i>
                        <h3 class="sonar-widget-title">Active Alerts</h3>
                        @if ((!IsLoading || Summary.HasLoadedOnce) && !ErrorMessage) {
                            <mj-badge
                                [Tone]="Summary.StatusTone"
                                Variant="subtle"
                                [Size]="IsCompactSurface ? 'xs' : 'sm'"
                                [Pill]="true"
                                [Dot]="Summary.TotalCount > 0"
                                [AriaLabel]="Summary.TotalCount + ' active alerts'"
                            >
                                {{ Summary.TotalCount }}
                            </mj-badge>
                        }
                    </div>
                    @if (!IsCompactSurface) {
                        <span class="sonar-widget-subtitle">
                            @if (Summary.ScopeLabel) {
                                {{ Summary.ScopeLabel }} · Unhandled band transitions
                            } @else {
                                Unhandled worsening band transitions across models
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
                        aria-label="Refresh Active Alerts"
                        title="Refresh"
                    >
                        <i class="fa-solid fa-rotate-right" [class.fa-spin]="IsLoading" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <div mjSurfaceBody class="sonar-aw-body">
                <div class="sonar-aw-kpi-grid" [class.sonar-aw-kpi-grid-compact]="IsCompactSurface">
                    <mj-stat-tile
                        class="sonar-aw-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        Label="Active Alerts"
                        [Value]="ErrorMessage ? '—' : Summary.TotalCount"
                        [BadgeText]="ErrorMessage ? 'Unavailable' : Summary.StatusLabel"
                        [BadgeTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        BadgeVariant="subtle"
                        IconName="alert-triangle"
                        [IconTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        [AriaLabel]="ErrorMessage ? 'Active Alerts unavailable' : 'Active Alerts: ' + Summary.TotalCount"
                    />
                    <mj-stat-tile
                        class="sonar-aw-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="Summary.CriticalCount > 0 ? 'error' : 'neutral'"
                        Label="Critical"
                        [Value]="Summary.CriticalCount"
                        [IconName]="IsCompactSurface ? null : 'activity'"
                        [IconTone]="Summary.CriticalCount > 0 ? 'error' : 'neutral'"
                        [AriaLabel]="'Critical Alerts: ' + Summary.CriticalCount"
                    />
                    @if (!IsCompactSurface) {
                        <mj-stat-tile
                            class="sonar-aw-tile"
                            Level="elevated"
                            Elevation="sm"
                            Size="sm"
                            [Tone]="Summary.WorseningCount > 0 ? 'warning' : 'neutral'"
                            Label="Worsening"
                            [Value]="Summary.WorseningCount"
                            IconName="arrow-down"
                            [IconTone]="Summary.WorseningCount > 0 ? 'warning' : 'neutral'"
                            [AriaLabel]="'Worsening Transitions: ' + Summary.WorseningCount"
                        />
                    }
                </div>

                <mj-card
                    class="sonar-aw-list-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    Gap="sm"
                    AriaLabel="Alert feed"
                >
                    <div mjCardHeader class="sonar-aw-card-header">
                        <span class="sonar-aw-card-title">Unhandled Transitions</span>
                        <mj-badge
                            Tone="neutral"
                            Variant="subtle"
                            Size="xs"
                            [Pill]="true"
                        >
                            @if (Summary.HasOverflow) {
                                {{ Summary.ShowingCount }} of {{ Summary.TotalCount }}
                            } @else {
                                {{ Summary.TotalCount }}
                            }
                        </mj-badge>
                    </div>

                    <div mjCardBody class="sonar-aw-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="sonar-widget-skeleton-list" role="status" aria-label="Loading active alerts">
                                <div class="sonar-widget-skeleton-row"></div>
                                <div class="sonar-widget-skeleton-row"></div>
                                @if (!IsCompactSurface) {
                                    <div class="sonar-widget-skeleton-row"></div>
                                }
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="sonar-aw-error-wrap" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="sonar-aw-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="error" Variant="subtle" Size="xs" [Pill]="true">Error</mj-badge>
                                    </span>
                                </mj-row>
                                <div class="sonar-aw-error-actions">
                                    <button type="button" class="sonar-widget-btn" (click)="loadContent()">Retry</button>
                                </div>
                            </div>
                        } @else if (Summary.VisibleAlerts.length === 0) {
                            <mj-row Density="sm" Tone="success" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="check" Size="sm" Tone="success" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-aw-state-text">
                                    All clear — no unhandled active alerts.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="success" Variant="subtle" Size="xs" [Pill]="true">Healthy</mj-badge>
                                </span>
                            </mj-row>
                        } @else {
                            <div class="sonar-aw-list">
                                @for (alert of Summary.VisibleAlerts; track alert.TransitionId) {
                                    <mj-row
                                        class="sonar-aw-row"
                                        [attr.data-alert-id]="alert.TransitionId"
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="alert.Tone"
                                        (AfterSelect)="OnOpenAlert(alert)"
                                    >
                                        <span mjRowLeading aria-hidden="true">
                                            <mj-icon
                                                [Name]="alert.IconName"
                                                [Size]="IsCompactSurface ? 'sm' : 'md'"
                                                [Tone]="alert.Tone"
                                                [Decorative]="true"
                                            />
                                        </span>

                                        <div mjRowContent class="sonar-aw-row-content">
                                            <span class="sonar-aw-row-title">{{ alert.RecordLabel }}</span>
                                            <span class="sonar-aw-row-meta">
                                                <span>{{ alert.TransitionLabel }}</span>
                                                @if (!IsCompactSurface) {
                                                    <span>· {{ alert.ModelName }}</span>
                                                }
                                                <span>· {{ alert.OccurredAtLabel }}</span>
                                            </span>
                                        </div>

                                        <div mjRowTrailing class="sonar-aw-row-trailing">
                                            @if (alert.NormalizedScore !== null && !IsCompactSurface) {
                                                <mj-badge Tone="neutral" Variant="outline" Size="xs" [Pill]="true">
                                                    {{ alert.NormalizedScore }}
                                                    @if (alert.DeltaLabel) {
                                                        ({{ alert.DeltaLabel }})
                                                    }
                                                </mj-badge>
                                            }
                                            <mj-badge
                                                [Tone]="alert.Tone"
                                                Variant="subtle"
                                                Size="xs"
                                                [Dot]="true"
                                                [Pill]="true"
                                            >
                                                {{ alert.SeverityLabel }}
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
            .sonar-aw-surface {
                width: 100%;
                height: 100%;
                min-width: 0;
            }

            .sonar-aw-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-3, 0.75rem);
                min-height: 0;
                width: 100%;
            }

            .sonar-widget-compact .sonar-aw-body {
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-aw-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-aw-kpi-grid-compact {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .sonar-aw-tile {
                min-width: 0;
            }

            .sonar-aw-list-card {
                width: 100%;
                min-width: 0;
            }

            .sonar-aw-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-aw-card-title {
                font-size: var(--mj-text-xs, 0.75rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-secondary);
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }

            .sonar-aw-card-body {
                min-height: 0;
            }

            .sonar-aw-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1-5, 0.375rem);
                max-height: 22rem;
                overflow-y: auto;
            }

            .sonar-aw-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .sonar-aw-row-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sonar-widget-compact .sonar-aw-row-title {
                font-size: var(--mj-text-xs, 0.75rem);
            }

            .sonar-aw-row-meta {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: var(--mj-space-1, 0.25rem);
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-aw-row-trailing {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
            }

            .sonar-aw-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-aw-error-wrap {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-aw-error-actions {
                display: flex;
                justify-content: flex-end;
            }

            @media (max-width: 640px) {
                .sonar-aw-kpi-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .sonar-aw-kpi-grid > :last-child:nth-child(odd) {
                    grid-column: 1 / -1;
                }

                .sonar-aw-card-header {
                    flex-wrap: wrap;
                }

                .sonar-aw-row-trailing {
                    flex-wrap: wrap;
                    justify-content: flex-end;
                }
            }

            @media (max-width: 340px) {
                .sonar-aw-kpi-grid,
                .sonar-aw-kpi-grid-compact {
                    grid-template-columns: minmax(0, 1fr);
                }
            }
        `,
    ],
})
export class SonarActiveAlertsWidgetComponent extends BaseSonarWidgetComponent {
    /** Canonical discovery metadata used by `DiscoverCompiledWidgets` and catalog registries. */
    public static readonly WidgetDiscoveryMetadata: SonarWidgetDiscoveryMetadata =
        SONAR_ACTIVE_ALERTS_WIDGET_METADATA;

    @Input() public ModelID: string | null = null;
    @Input() public MaxItems = DEFAULT_ACTIVE_ALERTS_MAX_ITEMS;
    @Input() public IncludeImproving = false;

    public Summary: SonarActiveAlertsSummary = ComputeActiveAlertsSummary({
        transitions: [],
        hasLoadedOnce: false,
    });

    private activeRequestId = 0;

    constructor() {
        super();
    }

    public get EffectiveModelId(): string | null {
        return this.readSettingString('modelId') ?? (this.ModelID?.trim() || null);
    }

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_ACTIVE_ALERTS_MAX_ITEMS, this.MaxItems, MAX_ACTIVE_ALERTS_CAP);
    }

    public get EffectiveIncludeImproving(): boolean {
        return this.readSettingBoolean('includeImproving', this.IncludeImproving);
    }

    /** Loads unhandled Sonar band transitions via `RunView` (`ResultType: 'simple'`) and updates `Summary`. */
    public override async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const provider = this.resolveProvider();
        const maxItems = this.EffectiveMaxItems;
        const includeImproving = this.EffectiveIncludeImproving;
        const scopeModelId = this.EffectiveModelId;

        if (!provider) {
            this.Summary = ComputeActiveAlertsSummary({
                transitions: [],
                maxItems,
                includeImproving,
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
            const filterParts = ['Handled = 0'];
            if (!includeImproving) {
                filterParts.push("Direction = 'Worsening'");
            }
            if (scopeModelId) {
                filterParts.push(`ScoreModelID = ${quoteUuidLiteral(scopeModelId)}`);
            }

            await SonarEngineBase.Instance.Config(false, provider.CurrentUser, provider);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!this.canReadEntity(provider, SONAR_ENTITY_SCORE_BAND_TRANSITIONS, provider.CurrentUser)) {
                this.Summary = ComputeActiveAlertsSummary({
                    transitions: [],
                    maxItems,
                    includeImproving,
                    scopeModelId,
                    hasLoadedOnce: true,
                });
                return;
            }

            const rv = RunView.FromMetadataProvider(provider);
            const fetchLimit = Math.max(maxItems * 3, 50);
            const [transitionRes] = await rv.RunViews<ScoreBandTransitionRow>(
                [
                    {
                        EntityName: SONAR_ENTITY_SCORE_BAND_TRANSITIONS,
                        Fields: TRANSITION_FIELDS,
                        ExtraFilter: filterParts.join(' AND '),
                        OrderBy: 'OccurredAt DESC',
                        MaxRows: fetchLimit,
                        ResultType: 'simple',
                    },
                ],
                provider.CurrentUser,
            );

            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!transitionRes?.Success) {
                throw new Error(transitionRes?.ErrorMessage || 'Unable to load active Sonar alerts.');
            }

            const transitions = (transitionRes.Results ?? []) as ScoreBandTransitionRow[];
            const { modelNamesById, bandsById, maxSeverityByBandSetId } = this.buildTaxonomyLookups();

            const { scoresByModelAndRecord, anchorNamesByRecordKey } = await this.enrichTransitions(
                provider,
                transitions,
            );
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            this.Summary = ComputeActiveAlertsSummary({
                transitions,
                maxItems,
                includeImproving,
                scopeModelId,
                modelNamesById,
                bandsById,
                maxSeverityByBandSetId,
                scoresByModelAndRecord,
                anchorNamesByRecordKey,
                hasLoadedOnce: true,
            });
            this.ErrorMessage = null;
        } catch (err) {
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }
            const message = err instanceof Error ? err.message : 'Unable to load active Sonar alerts.';
            this.ErrorMessage = message;
            this.Summary = ComputeActiveAlertsSummary({
                transitions: [],
                maxItems,
                includeImproving,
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

    /** Routes an upward open-record intent when the operator selects an alert row. */
    public OnOpenAlert(alert: SonarActiveAlertItem): void {
        if (alert.ScoreId) {
            this.openEntityRecord(SONAR_ENTITY_SCORES, alert.ScoreId);
            return;
        }
        this.openEntityRecord(SONAR_ENTITY_SCORE_BAND_TRANSITIONS, alert.TransitionId);
    }

    private buildTaxonomyLookups(): {
        modelNamesById: Map<string, string>;
        bandsById: Map<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>>;
        maxSeverityByBandSetId: Map<string, number>;
    } {
        const modelNamesById = new Map<string, string>();
        for (const model of SonarEngineBase.Instance.ScoreModels) {
            modelNamesById.set(normalizeUuid(model.ID), model.Name);
        }

        const bandsById = new Map<
            string,
            Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>
        >();
        const maxSeverityByBandSetId = new Map<string, number>();

        for (const band of SonarEngineBase.Instance.ScoreBands) {
            bandsById.set(normalizeUuid(band.ID), {
                ID: band.ID,
                BandSetID: band.BandSetID,
                Label: band.Label,
                Severity: band.Severity,
            });
            const setKey = normalizeUuid(band.BandSetID);
            const prev = maxSeverityByBandSetId.get(setKey) ?? 0;
            if (band.Severity > prev) {
                maxSeverityByBandSetId.set(setKey, band.Severity);
            }
        }

        return { modelNamesById, bandsById, maxSeverityByBandSetId };
    }

    private async enrichTransitions(
        provider: IMetadataProvider,
        transitions: readonly ScoreBandTransitionRow[],
    ): Promise<{
        scoresByModelAndRecord: Map<string, AlertScoreSnapshotRow>;
        anchorNamesByRecordKey: Map<string, string>;
    }> {
        const scoresByModelAndRecord = new Map<string, AlertScoreSnapshotRow>();
        const anchorNamesByRecordKey = new Map<string, string>();

        if (transitions.length === 0 || !this.canReadEntity(provider, SONAR_ENTITY_SCORES, provider.CurrentUser)) {
            return { scoresByModelAndRecord, anchorNamesByRecordKey };
        }

        const recordIds = [...new Set(transitions.map((t) => t.AnchorRecordID).filter(Boolean))].slice(0, 50);
        if (recordIds.length === 0) {
            return { scoresByModelAndRecord, anchorNamesByRecordKey };
        }

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const inList = recordIds.map((id) => quoteSqlString(id)).join(',');
            const [scoreRes] = await rv.RunViews<AlertScoreSnapshotRow>(
                [
                    {
                        EntityName: SONAR_ENTITY_SCORES,
                        Fields: SCORE_ENRICHMENT_FIELDS,
                        ExtraFilter: `AnchorRecordID IN (${inList})`,
                        ResultType: 'simple',
                        MaxRows: 100,
                    },
                ],
                provider.CurrentUser,
            );

            if (!scoreRes?.Success || !Array.isArray(scoreRes.Results)) {
                return { scoresByModelAndRecord, anchorNamesByRecordKey };
            }

            const scores = scoreRes.Results as AlertScoreSnapshotRow[];
            for (const s of scores) {
                scoresByModelAndRecord.set(buildCompositeKey(s.ScoreModelID, s.AnchorRecordID), s);
            }

            const anchorRequests: RunViewParams[] = [];
            const requestMeta: Array<{
                entityName: string;
                pk: string;
                nameField: string | null;
                modelIds: Set<string>;
            }> = [];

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

            const providerEntities = Array.isArray(provider.Entities) ? provider.Entities : [];
            for (const [anchorEntityId, entry] of byEntityId) {
                const ent = providerEntities.find((e) => normalizeUuid(e.ID) === normalizeUuid(anchorEntityId));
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
                requestMeta.push({ entityName: ent.Name, pk, nameField, modelIds: entry.modelIds });
            }

            if (anchorRequests.length > 0) {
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
                        const label = composeAnchorDisplayName(row, meta.nameField, recordId);
                        for (const modelId of meta.modelIds) {
                            anchorNamesByRecordKey.set(buildCompositeKey(modelId, recordId), label);
                        }
                    }
                });
            }
        } catch {
            // Optional enrichment must never fail the primary active-alerts query.
        }

        return { scoresByModelAndRecord, anchorNamesByRecordKey };
    }
}

function composeAnchorDisplayName(
    row: Record<string, string | number | null>,
    nameField: string | null,
    fallbackId: string,
): string {
    const pick = (key: string): string | null => {
        const val = row[key];
        if (val == null) return null;
        const text = String(val).trim();
        return text.length > 0 ? text : null;
    };
    const first = pick('FirstName');
    const last = pick('LastName');
    if (first && last) {
        return `${first} ${last}`;
    }
    const named = nameField ? pick(nameField) : null;
    return named ?? first ?? last ?? pick('Name') ?? pick('Email') ?? fallbackId;
}

/**
 * Tree-shaking retention hook ensuring `SonarActiveAlertsWidget` remains registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadSonarActiveAlertsWidget(): void {
    void SonarActiveAlertsWidgetComponent;
}
