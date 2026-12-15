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
    type mjBizAppsSonarFactorEntity,
    type mjBizAppsSonarScoreFactorContributionEntity,
    type mjBizAppsSonarScoreRecomputeRunEntity,
} from '@mj-biz-apps/sonar-entities';
import {
    BaseSonarWidgetComponent,
    quoteUuidLiteral,
    SONAR_SOURCE_APP,
    SONAR_WIDGET_SHARED_STYLES,
    type SonarMetricTrend,
    type SonarPrimitiveTone,
    type SonarWidgetDiscoveryMetadata,
    type SonarWidgetSettingsSchema,
    type SonarWidgetSurface,
} from './sonar-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link SonarSignalHealthWidgetComponent}. */
export const SONAR_SIGNAL_HEALTH_WIDGET_CLASS = 'SonarSignalHealthWidget';

/** Canonical MJ entity names queried by {@link SonarSignalHealthWidgetComponent}. */
export const SONAR_ENTITY_FACTORS = 'MJ_BizApps_Sonar: Factors';
export const SONAR_ENTITY_SCORE_RECOMPUTE_RUNS = 'MJ_BizApps_Sonar: Score Recompute Runs';
export const SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS = 'MJ_BizApps_Sonar: Score Factor Contributions';

/** Default and boundary thresholds for Signal Health display and staleness detection. */
export const DEFAULT_SIGNAL_HEALTH_MAX_ITEMS = 8;
export const MAX_SIGNAL_HEALTH_CAP = 25;
export const DEFAULT_SIGNAL_STALE_DAYS = 30;
export const MAX_SIGNAL_STALE_DAYS = 365;
const MS_PER_DAY = 86_400_000;
const CONTRIBUTION_FILTER_CHUNK_SIZE = 200;

/** Host surface union including mobile alongside canonical MJ widget surfaces. */
export type SonarSignalHealthSurface = SonarWidgetSurface | 'mobile';

/** Supported host surfaces for {@link SonarSignalHealthWidgetComponent}. */
export const SONAR_SIGNAL_HEALTH_SUPPORTED_SURFACES: readonly SonarSignalHealthSurface[] = [
    'home',
    'dashboard',
    'mobile',
    'tray',
];

const BASE_SIGNAL_HEALTH_SURFACES: readonly SonarWidgetSurface[] = ['home', 'dashboard', 'tray'];

const COMPACT_SIGNAL_SURFACES: readonly string[] = [
    'desktop-widget',
    'tray',
    'companion',
    'mobile',
];

const RECOMPUTE_RUN_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'Status',
    'StartedAt',
    'CompletedAt',
    'RecordsScored',
    'DurationMs',
    'ErrorsJSON',
    'ScoreModel',
];

const CONTRIBUTION_SAMPLE_FIELDS: string[] = [
    'FactorID',
    'HadData',
    'MissingDataApplied',
];

/** Projected factor metadata row for Signal Health evaluation. */
export type SignalFactorRow = Pick<
    mjBizAppsSonarFactorEntity,
    'ID' | 'Name' | 'Slug' | 'ScoreModelID' | 'FactorType' | 'PromotionState' | 'IsExpensive' | 'ScoreModel'
> & {
    LastValidatedAt?: Date | string | null;
};

/** Projected simple-object row for `MJ_BizApps_Sonar: Score Recompute Runs`. */
export type SignalRecomputeRunRow = Pick<
    mjBizAppsSonarScoreRecomputeRunEntity,
    'ID' | 'ScoreModelID' | 'Status' | 'RecordsScored' | 'DurationMs' | 'ErrorsJSON' | 'ScoreModel'
> & {
    StartedAt?: Date | string | null;
    CompletedAt?: Date | string | null;
};

/** Projected simple-object row for `MJ_BizApps_Sonar: Score Factor Contributions`. */
export type SignalContributionSampleRow = Pick<
    mjBizAppsSonarScoreFactorContributionEntity,
    'FactorID' | 'HadData' | 'MissingDataApplied'
>;

type SignalTelemetryRow = SignalRecomputeRunRow | SignalContributionSampleRow;

function isSignalRecomputeRunRow(row: SignalTelemetryRow): row is SignalRecomputeRunRow {
    return 'ID' in row && 'Status' in row;
}

function isSignalContributionSampleRow(row: SignalTelemetryRow): row is SignalContributionSampleRow {
    return 'FactorID' in row && 'HadData' in row;
}

/** Health classification levels for a Sonar signal. */
export type SignalHealthSeverity = 'healthy' | 'warning' | 'critical';

/** Icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
export type SignalHealthIconName = 'check' | 'alert-triangle' | 'info' | 'activity';

/** Presentation view model for one Sonar signal row. */
export interface SonarSignalHealthItem {
    readonly FactorId: string;
    readonly Name: string;
    readonly Slug: string;
    readonly ScoreModelId: string | null;
    readonly ModelName: string | null;
    readonly FactorType: mjBizAppsSonarFactorEntity['FactorType'];
    readonly FactorTypeLabel: string;
    readonly PromotionState: mjBizAppsSonarFactorEntity['PromotionState'];
    readonly Severity: SignalHealthSeverity;
    readonly HealthLabel: string;
    readonly DetailLabel: string;
    readonly Tone: SonarPrimitiveTone;
    readonly IconName: SignalHealthIconName;
    readonly DataCoveragePercent: number | null;
    readonly DataCoverageLabel: string | null;
    readonly IsExpensive: boolean;
}

/** Input accepted by {@link ComputeSignalHealthSummary}. */
export interface SignalHealthComputationInput {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readonly factors: readonly SignalFactorRow[];
    readonly recomputeRuns?: readonly SignalRecomputeRunRow[];
    readonly contributions?: readonly SignalContributionSampleRow[];
    readonly modelNamesById?: ReadonlyMap<string, string>;
    readonly scopeModelId?: string | null;
    readonly maxItems?: number;
    readonly degradedOnly?: boolean;
    readonly staleDays?: number;
    readonly hasLoadedOnce?: boolean;
    readonly nowMs?: number;
}

/** Deterministic summary view model rendered by {@link SonarSignalHealthWidgetComponent}. */
export interface SonarSignalHealthSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly HealthyCount: number;
    readonly WarningCount: number;
    readonly CriticalCount: number;
    readonly DegradedCount: number;
    readonly HealthPercent: number | null;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly StatusTone: SonarPrimitiveTone;
    readonly StatusLabel: string;
    readonly Trend: SonarMetricTrend;
    readonly CoverageDeltaLabel: string | null;
    readonly ScopeLabel: string | null;
    readonly VisibleSignals: readonly SonarSignalHealthItem[];
}

/** Discovery metadata extending MJ's `WidgetDiscoveryMetadata` with Sonar catalog fields. */
export interface SonarSignalHealthWidgetDiscoveryMetadata  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    extends Omit<SonarWidgetDiscoveryMetadata, 'SupportedSurfaces' | 'supportedSurfaces'> {
    readonly SupportedSurfaces: readonly SonarSignalHealthSurface[];
    readonly supportedSurfaces: readonly SonarSignalHealthSurface[];
}

const SIGNAL_HEALTH_SETTINGS_SCHEMA: SonarWidgetSettingsSchema = {
    type: 'object',
    title: 'Signal Health Settings',
    properties: {
        modelId: {
            type: 'string',
            title: 'Score Model ID',
            description: 'Optional Score Model UUID to scope signal health to a single model.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Signals',
            description: 'Maximum number of signals displayed in the health feed.',
            minimum: 1,
            maximum: MAX_SIGNAL_HEALTH_CAP,
            default: DEFAULT_SIGNAL_HEALTH_MAX_ITEMS,
        },
        degradedOnly: {
            type: 'boolean',
            title: 'Degraded Only',
            description: 'Display only signals with warnings or failures.',
            default: false,
        },
        staleDays: {
            type: 'integer',
            title: 'Stale Validation Threshold (Days)',
            description: 'Days after LastValidatedAt before a signal is flagged stale.',
            minimum: 1,
            maximum: MAX_SIGNAL_STALE_DAYS,
            default: DEFAULT_SIGNAL_STALE_DAYS,
        },
    },
    additionalProperties: false,
};

const BASE_SIGNAL_HEALTH_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
    {
        Name: SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
        Title: 'Signal Health',
        Description:
            'Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.',
        Icon: 'fa-solid fa-signal',
        SupportedSurfaces: BASE_SIGNAL_HEALTH_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'modelId',
                type: 'string',
                required: false,
                description: 'Optional Score Model UUID to scope signal health to one model.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_SIGNAL_HEALTH_MAX_ITEMS,
                description: 'Maximum number of signal rows rendered in the widget.',
            },
            {
                name: 'degradedOnly',
                type: 'boolean',
                required: false,
                defaultValue: false,
                description: 'Show only degraded or failing signals.',
            },
            {
                name: 'staleDays',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_SIGNAL_STALE_DAYS,
                description: 'Validation age threshold in days before flagging a signal as stale.',
            },
        ],
        SettingsSchema: SIGNAL_HEALTH_SETTINGS_SCHEMA,
    },
);

/** Canonical widget discovery metadata descriptor for {@link SonarSignalHealthWidgetComponent}. */
export const SONAR_SIGNAL_HEALTH_WIDGET_METADATA: SonarSignalHealthWidgetDiscoveryMetadata = {
    ...BASE_SIGNAL_HEALTH_DISCOVERY,
    SupportedSurfaces: SONAR_SIGNAL_HEALTH_SUPPORTED_SURFACES,
    id: SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
    title: 'Signal Health',
    description:
        'Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.',
    category: 'Signals & Monitoring',
    icon: 'fa-solid fa-signal',
    sourceApp: SONAR_SOURCE_APP,
    kind: 'compiled-angular',
    classRegistrationKey: SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
    supportedSurfaces: SONAR_SIGNAL_HEALTH_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
};

function normalizeUuid(value: string | null | undefined): string {
    return value ? value.trim().toLowerCase() : '';
}

function chunkIds(ids: readonly string[], chunkSize: number): string[][] {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += chunkSize) {
        chunks.push(ids.slice(i, i + chunkSize));
    }
    return chunks;
}

interface ContributionScopePlan {
    readonly shouldQuery: boolean;
    readonly extraFilters: readonly (string | undefined)[];
}

function parseTimestampMs(raw: Date | string | null | undefined): number {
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

function formatFactorTypeLabel(factorType: mjBizAppsSonarFactorEntity['FactorType']): string {
    switch (factorType) {
        case 'ActionBacked':
            return 'Action';
        case 'DerivedFromScore':
            return 'Derived';
        case 'Constant':
            return 'Constant';
        default:
            return 'Declarative';
    }
}

interface CoverageAggregate {
    total: number;
    hadData: number;
}

function buildContributionCoverageByFactor(
    contributions: readonly SignalContributionSampleRow[] | undefined,
): Map<string, CoverageAggregate> {
    const map = new Map<string, CoverageAggregate>();
    if (!contributions) {
        return map;
    }
    for (const row of contributions) {
        const key = normalizeUuid(row.FactorID);
        if (!key) continue;
        const agg = map.get(key) ?? { total: 0, hadData: 0 };
        agg.total += 1;
        if (row.HadData) {
            agg.hadData += 1;
        }
        map.set(key, agg);
    }
    return map;
}

function buildLatestRunsByModel(
    runs: readonly SignalRecomputeRunRow[] | undefined,
): Map<string, SignalRecomputeRunRow> {
    const latest = new Map<string, { ms: number; row: SignalRecomputeRunRow }>();
    if (!runs) {
        return new Map();
    }
    for (const row of runs) {
        const key = normalizeUuid(row.ScoreModelID);
        if (!key) continue;
        const ms = parseTimestampMs(row.CompletedAt ?? row.StartedAt);
        const existing = latest.get(key);
        if (!existing || ms > existing.ms) {
            latest.set(key, { ms, row });
        }
    }
    const result = new Map<string, SignalRecomputeRunRow>();
    for (const [key, entry] of latest) {
        result.set(key, entry.row);
    }
    return result;
}

interface FactorEvaluationOutcome {
    readonly severity: SignalHealthSeverity;
    readonly healthLabel: string;
    readonly detailLabel: string;
    readonly tone: SonarPrimitiveTone;
    readonly iconName: SignalHealthIconName;
    readonly coveragePct: number | null;
}

function evaluateFactorHealth(params: {
    factor: SignalFactorRow;
    latestRun: SignalRecomputeRunRow | undefined;
    coverage: CoverageAggregate | undefined;
    staleCutoffMs: number;
}): FactorEvaluationOutcome {
    const { factor, latestRun, coverage, staleCutoffMs } = params;
    const coveragePct =
        coverage && coverage.total > 0 ? Math.round((coverage.hadData / coverage.total) * 100) : null;

    if (latestRun?.Status === 'Failed') {
        return {
            severity: 'critical',
            healthLabel: 'Run Failed',
            detailLabel: 'Latest model recompute failed',
            tone: 'error',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    if (coveragePct !== null && coveragePct === 0) {
        return {
            severity: 'critical',
            healthLabel: 'No Data',
            detailLabel: '0% sample coverage',
            tone: 'error',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    if (factor.FactorType === 'ActionBacked' && factor.PromotionState !== 'Approved') {
        const stateLabel = factor.PromotionState ?? 'Draft';
        return {
            severity: 'warning',
            healthLabel: stateLabel,
            detailLabel: stateLabel === 'Deprecated' ? 'Signal deprecated' : 'Pending approval gate',
            tone: 'warning',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    if (latestRun?.Status === 'PartialSuccess') {
        return {
            severity: 'warning',
            healthLabel: 'Partial Run',
            detailLabel: 'Latest recompute had errors',
            tone: 'warning',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    if (coveragePct !== null && coveragePct < 50) {
        return {
            severity: 'warning',
            healthLabel: 'Low Data',
            detailLabel: `${coveragePct}% sample coverage`,
            tone: 'warning',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    const validatedMs = parseTimestampMs(factor.LastValidatedAt);
    if (validatedMs > 0 && validatedMs < staleCutoffMs) {
        return {
            severity: 'warning',
            healthLabel: 'Stale',
            detailLabel: 'Validation overdue',
            tone: 'warning',
            iconName: 'alert-triangle',
            coveragePct,
        };
    }

    return {
        severity: 'healthy',
        healthLabel: 'Healthy',
        detailLabel: coveragePct !== null ? `${coveragePct}% data coverage` : 'Active & healthy',
        tone: 'success',
        iconName: 'check',
        coveragePct,
    };
}

const SEVERITY_SORT_RANK: Readonly<Record<SignalHealthSeverity, number>> = {
    critical: 0,
    warning: 1,
    healthy: 2,
};

function resolveSummaryStatus(
    totalCount: number,
    criticalCount: number,
    degradedCount: number,
): {
    statusTone: SonarPrimitiveTone;
    statusLabel: string;
    trend: SonarMetricTrend;
    healthPercent: number | null;
    coverageDeltaLabel: string | null;
} {
    if (totalCount === 0) {
        return {
            statusTone: 'neutral',
            statusLabel: 'No signals',
            trend: 'flat',
            healthPercent: null,
            coverageDeltaLabel: null,
        };
    }
    const healthyCount = totalCount - degradedCount;
    const healthPercent = Math.round((healthyCount / totalCount) * 100);
    if (criticalCount > 0) {
        return {
            statusTone: 'error',
            statusLabel: `${criticalCount} critical`,
            trend: 'down',
            healthPercent,
            coverageDeltaLabel: `${degradedCount} attention`,
        };
    }
    if (degradedCount > 0) {
        return {
            statusTone: 'warning',
            statusLabel: `${degradedCount} degraded`,
            trend: 'down',
            healthPercent,
            coverageDeltaLabel: `${degradedCount} attention`,
        };
    }
    return {
        statusTone: 'success',
        statusLabel: 'All healthy',
        trend: 'up',
        healthPercent,
        coverageDeltaLabel: `${healthyCount}/${totalCount} ok`,
    };
}

/**
 * Pure deterministic summary computation for {@link SonarSignalHealthWidgetComponent}.
 * Evaluates factor governance, latest model recompute run status, validation freshness,
 * and factor data coverage into typed KPIs and sorted feed items.
 */
export function ComputeSignalHealthSummary(
    input: SignalHealthComputationInput,
): SonarSignalHealthSummary {
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_SIGNAL_HEALTH_CAP)
            : DEFAULT_SIGNAL_HEALTH_MAX_ITEMS;
    const staleDays =
        typeof input.staleDays === 'number' && Number.isInteger(input.staleDays) && input.staleDays >= 1
            ? Math.min(input.staleDays, MAX_SIGNAL_STALE_DAYS)
            : DEFAULT_SIGNAL_STALE_DAYS;
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const staleCutoffMs = nowMs - staleDays * MS_PER_DAY;
    const scopeModelIdNorm = normalizeUuid(input.scopeModelId);
    const degradedOnly = input.degradedOnly === true;

    const latestRunsByModel = buildLatestRunsByModel(input.recomputeRuns);
    const coverageByFactor = buildContributionCoverageByFactor(input.contributions);

    const scopedFactors = input.factors.filter(
        (f) => !scopeModelIdNorm || normalizeUuid(f.ScoreModelID) === scopeModelIdNorm,
    );

    const evaluated: SonarSignalHealthItem[] = [];
    let healthyCount = 0;
    let warningCount = 0;
    let criticalCount = 0;

    for (const factor of scopedFactors) {
        const modelKey = normalizeUuid(factor.ScoreModelID);
        const outcome = evaluateFactorHealth({
            factor,
            latestRun: modelKey ? latestRunsByModel.get(modelKey) : undefined,
            coverage: coverageByFactor.get(normalizeUuid(factor.ID)),
            staleCutoffMs,
        });

        if (outcome.severity === 'critical') {
            criticalCount += 1;
        } else if (outcome.severity === 'warning') {
            warningCount += 1;
        } else {
            healthyCount += 1;
        }

        if (degradedOnly && outcome.severity === 'healthy') {
            continue;
        }

        const modelName =
            (modelKey ? input.modelNamesById?.get(modelKey) : undefined) ??
            factor.ScoreModel?.trim() ??
            null;

        evaluated.push({
            FactorId: factor.ID,
            Name: factor.Name,
            Slug: factor.Slug,
            ScoreModelId: factor.ScoreModelID,
            ModelName: modelName,
            FactorType: factor.FactorType,
            FactorTypeLabel: formatFactorTypeLabel(factor.FactorType),
            PromotionState: factor.PromotionState,
            Severity: outcome.severity,
            HealthLabel: outcome.healthLabel,
            DetailLabel: outcome.detailLabel,
            Tone: outcome.tone,
            IconName: outcome.iconName,
            DataCoveragePercent: outcome.coveragePct,
            DataCoverageLabel: outcome.coveragePct !== null ? `${outcome.coveragePct}%` : null,
            IsExpensive: factor.IsExpensive,
        });
    }

    evaluated.sort(
        (a, b) => SEVERITY_SORT_RANK[a.Severity] - SEVERITY_SORT_RANK[b.Severity] || a.Name.localeCompare(b.Name),
    );

    const totalCount = scopedFactors.length;
    const degradedCount = warningCount + criticalCount;
    const visibleSignals = evaluated.slice(0, maxItems);
    const showingCount = visibleSignals.length;
    const hasOverflow = evaluated.length > showingCount;
    const status = resolveSummaryStatus(totalCount, criticalCount, degradedCount);

    const scopeLabel =
        scopeModelIdNorm && input.modelNamesById?.get(scopeModelIdNorm)
            ? input.modelNamesById.get(scopeModelIdNorm) ?? null
            : null;

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: totalCount,
        HealthyCount: healthyCount,
        WarningCount: warningCount,
        CriticalCount: criticalCount,
        DegradedCount: degradedCount,
        HealthPercent: status.healthPercent,
        ShowingCount: showingCount,
        HasOverflow: hasOverflow,
        StatusTone: status.statusTone,
        StatusLabel: status.statusLabel,
        Trend: status.trend,
        CoverageDeltaLabel: status.coverageDeltaLabel,
        ScopeLabel: scopeLabel,
        VisibleSignals: visibleSignals,
    };
}

/**
 * Compiled Angular dashboard widget monitoring Sonar signal health across
 * `home`, `dashboard`, `mobile`, and `tray` surfaces, composed exclusively from
 * `@memberjunction/ui-primitives-core/angular`.
 */
@RegisterClass(BaseDashboardPart, SONAR_SIGNAL_HEALTH_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'sonar-signal-health-widget',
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
            class="sonar-sh-surface"
            [class.sonar-widget-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Signal Health"
        >
            <header mjSurfaceHeader class="sonar-widget-header">
                <div class="sonar-widget-title-group">
                    <div class="sonar-widget-title-row">
                        <i class="fa-solid fa-signal sonar-widget-title-icon" aria-hidden="true"></i>
                        <h3 class="sonar-widget-title">Signal Health</h3>
                        @if ((!IsLoading || Summary.HasLoadedOnce) && !ErrorMessage) {
                            <mj-badge
                                [Tone]="Summary.StatusTone"
                                Variant="subtle"
                                [Size]="IsCompactSurface ? 'xs' : 'sm'"
                                [Pill]="true"
                                [Dot]="Summary.DegradedCount > 0"
                                [AriaLabel]="Summary.StatusLabel"
                            >
                                {{ Summary.DegradedCount > 0 ? Summary.DegradedCount : Summary.HealthyCount }}
                            </mj-badge>
                        }
                    </div>
                    @if (!IsCompactSurface) {
                        <span class="sonar-widget-subtitle">
                            @if (Summary.ScopeLabel) {
                                {{ Summary.ScopeLabel }} · Signal governance &amp; run telemetry
                            } @else {
                                Scoring signal governance, coverage &amp; recompute health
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
                        aria-label="Refresh Signal Health"
                        title="Refresh"
                    >
                        <i class="fa-solid fa-rotate-right" [class.fa-spin]="IsLoading" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <div mjSurfaceBody class="sonar-sh-body">
                <div class="sonar-sh-kpi-grid" [class.sonar-sh-kpi-grid-compact]="IsCompactSurface">
                    <mj-stat-tile
                        class="sonar-sh-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        Label="Healthy Signals"
                        [Value]="ErrorMessage ? '—' : Summary.HealthyCount"
                        [BadgeText]="ErrorMessage ? 'Unavailable' : Summary.StatusLabel"
                        [BadgeTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        BadgeVariant="subtle"
                        IconName="activity"
                        [IconTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        [AriaLabel]="ErrorMessage ? 'Signal Health unavailable' : 'Healthy Signals: ' + Summary.HealthyCount"
                    />
                    <mj-stat-tile
                        class="sonar-sh-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="Summary.CriticalCount > 0 ? 'error' : Summary.DegradedCount > 0 ? 'warning' : 'neutral'"
                        Label="Degraded"
                        [Value]="Summary.DegradedCount"
                        [IconName]="IsCompactSurface ? null : 'alert-triangle'"
                        [IconTone]="Summary.CriticalCount > 0 ? 'error' : Summary.DegradedCount > 0 ? 'warning' : 'neutral'"
                        [AriaLabel]="'Degraded Signals: ' + Summary.DegradedCount"
                    />
                    @if (!IsCompactSurface) {
                        <mj-stat-tile
                            class="sonar-sh-tile"
                            Level="elevated"
                            Elevation="sm"
                            Size="sm"
                            Tone="neutral"
                            Label="Total Signals"
                            [Value]="Summary.TotalCount"
                            IconName="chart-line"
                            IconTone="neutral"
                            [AriaLabel]="'Total Signals: ' + Summary.TotalCount"
                        />
                    }
                </div>

                <mj-card
                    class="sonar-sh-list-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    Gap="sm"
                    AriaLabel="Signal health feed"
                >
                    <div mjCardHeader class="sonar-sh-card-header">
                        <span class="sonar-sh-card-title">Signal Diagnostics</span>
                        <div class="sonar-sh-card-header-right">
                            <mj-metric
                                class="sonar-sh-health-metric"
                                Size="xs"
                                Density="xs"
                                [Value]="ErrorMessage ? null : Summary.HealthPercent"
                                Unit="%"
                                [Trend]="Summary.Trend"
                                [FormattedDelta]="IsCompactSurface ? null : Summary.CoverageDeltaLabel"
                                [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                                [AriaLabel]="Summary.HealthPercent !== null ? 'Signal health rate ' + Summary.HealthPercent + '%' : 'Signal health rate unavailable'"
                            />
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
                    </div>

                    <div mjCardBody class="sonar-sh-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="sonar-widget-skeleton-list" role="status" aria-label="Loading signal health">
                                <div class="sonar-widget-skeleton-row"></div>
                                <div class="sonar-widget-skeleton-row"></div>
                                @if (!IsCompactSurface) {
                                    <div class="sonar-widget-skeleton-row"></div>
                                }
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="sonar-sh-error-wrap" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="sonar-sh-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="error" Variant="subtle" Size="xs" [Pill]="true">Error</mj-badge>
                                    </span>
                                </mj-row>
                                <div class="sonar-sh-error-actions">
                                    <button type="button" class="sonar-widget-btn" (click)="loadContent()">Retry</button>
                                </div>
                            </div>
                        } @else if (Summary.TotalCount === 0) {
                            <mj-row Density="sm" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-sh-state-text">
                                    No scoring signals configured yet.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Empty</mj-badge>
                                </span>
                            </mj-row>
                        } @else if (Summary.VisibleSignals.length === 0) {
                            <mj-row Density="sm" Tone="success" data-state="healthy-filtered">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="check" Size="sm" Tone="success" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-sh-state-text">
                                    All signals healthy — no degraded signals found.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="success" Variant="subtle" Size="xs" [Pill]="true">Healthy</mj-badge>
                                </span>
                            </mj-row>
                        } @else {
                            <div class="sonar-sh-list">
                                @for (signal of Summary.VisibleSignals; track signal.FactorId) {
                                    <mj-row
                                        class="sonar-sh-row"
                                        [attr.data-signal-id]="signal.FactorId"
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="signal.Tone"
                                        (AfterSelect)="OnOpenSignal(signal)"
                                    >
                                        <span mjRowLeading aria-hidden="true">
                                            <mj-icon
                                                [Name]="signal.IconName"
                                                [Size]="IsCompactSurface ? 'sm' : 'md'"
                                                [Tone]="signal.Tone"
                                                [Decorative]="true"
                                            />
                                        </span>

                                        <div mjRowContent class="sonar-sh-row-content">
                                            <span class="sonar-sh-row-title">{{ signal.Name }}</span>
                                            <span class="sonar-sh-row-meta">
                                                <span>{{ signal.FactorTypeLabel }}</span>
                                                @if (!IsCompactSurface && signal.ModelName) {
                                                    <span>· {{ signal.ModelName }}</span>
                                                }
                                                <span>· {{ signal.DetailLabel }}</span>
                                            </span>
                                        </div>

                                        <div mjRowTrailing class="sonar-sh-row-trailing">
                                            @if (signal.DataCoverageLabel && !IsCompactSurface) {
                                                <mj-badge Tone="neutral" Variant="outline" Size="xs" [Pill]="true">
                                                    {{ signal.DataCoverageLabel }}
                                                </mj-badge>
                                            }
                                            <mj-badge
                                                [Tone]="signal.Tone"
                                                Variant="subtle"
                                                Size="xs"
                                                [Dot]="true"
                                                [Pill]="true"
                                            >
                                                {{ signal.HealthLabel }}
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
            .sonar-sh-surface {
                width: 100%;
                height: 100%;
                min-width: 0;
            }

            .sonar-sh-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-3, 0.75rem);
                min-height: 0;
                width: 100%;
            }

            .sonar-widget-compact .sonar-sh-body {
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-sh-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-sh-kpi-grid-compact {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .sonar-sh-tile {
                min-width: 0;
            }

            .sonar-sh-list-card {
                width: 100%;
                min-width: 0;
            }

            .sonar-sh-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-sh-card-header-right {
                display: flex;
                align-items: center;
                gap: var(--mj-space-2, 0.5rem);
                flex-shrink: 0;
            }

            .sonar-sh-health-metric {
                display: inline-flex;
                align-items: center;
                gap: var(--mj-space-1, 0.25rem);
            }

            .sonar-sh-card-title {
                font-size: var(--mj-text-xs, 0.75rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-secondary);
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }

            .sonar-sh-card-body {
                min-height: 0;
            }

            .sonar-sh-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1-5, 0.375rem);
                max-height: 22rem;
                overflow-y: auto;
            }

            .sonar-sh-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .sonar-sh-row-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sonar-widget-compact .sonar-sh-row-title {
                font-size: var(--mj-text-xs, 0.75rem);
            }

            .sonar-sh-row-meta {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: var(--mj-space-1, 0.25rem);
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-sh-row-trailing {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
            }

            .sonar-sh-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-sh-error-wrap {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-sh-error-actions {
                display: flex;
                justify-content: flex-end;
            }

            @media (max-width: 640px) {
                .sonar-sh-kpi-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .sonar-sh-kpi-grid > :last-child:nth-child(odd) {
                    grid-column: 1 / -1;
                }

                .sonar-sh-card-header,
                .sonar-sh-card-header-right {
                    flex-wrap: wrap;
                }

                .sonar-sh-row-trailing {
                    flex-wrap: wrap;
                    justify-content: flex-end;
                }
            }

            @media (max-width: 340px) {
                .sonar-sh-kpi-grid,
                .sonar-sh-kpi-grid-compact {
                    grid-template-columns: minmax(0, 1fr);
                }
            }
        `,
    ],
})
export class SonarSignalHealthWidgetComponent extends BaseSonarWidgetComponent {
    /** Canonical discovery metadata used by `DiscoverCompiledWidgets` and catalog registries. */
    public static readonly WidgetDiscoveryMetadata: SonarSignalHealthWidgetDiscoveryMetadata =
        SONAR_SIGNAL_HEALTH_WIDGET_METADATA;

    @Input() public ModelID: string | null = null;
    @Input() public MaxItems = DEFAULT_SIGNAL_HEALTH_MAX_ITEMS;
    @Input() public DegradedOnly = false;
    @Input() public StaleDays = DEFAULT_SIGNAL_STALE_DAYS;

    public Summary: SonarSignalHealthSummary = ComputeSignalHealthSummary({
        factors: [],
        hasLoadedOnce: false,
    });

    private activeRequestId = 0;

    constructor() {
        super();
    }

    /** True on compact surfaces (`mobile`, `tray`, `desktop-widget`, `companion`, `sm`, or `hostContext.isCompact`). */
    public override get IsCompactSurface(): boolean {
        return super.IsCompactSurface || COMPACT_SIGNAL_SURFACES.includes(this.surface);
    }

    public get EffectiveModelId(): string | null {
        return this.readSettingString('modelId') ?? (this.ModelID?.trim() || null);
    }

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_SIGNAL_HEALTH_MAX_ITEMS, this.MaxItems, MAX_SIGNAL_HEALTH_CAP);
    }

    public get EffectiveDegradedOnly(): boolean {
        return this.readSettingBoolean('degradedOnly', this.DegradedOnly);
    }

    public get EffectiveStaleDays(): number {
        const raw = this._widgetHostPropsOrSettingsNumber('staleDays', this.StaleDays);
        if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) {
            return Math.min(raw, MAX_SIGNAL_STALE_DAYS);
        }
        return DEFAULT_SIGNAL_STALE_DAYS;
    }

    /** Loads Sonar factor taxonomy and recompute/coverage telemetry via batched `RunViews` (`ResultType: 'simple'`). */
    public override async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const provider = this.resolveProvider();
        const maxItems = this.EffectiveMaxItems;
        const degradedOnly = this.EffectiveDegradedOnly;
        const staleDays = this.EffectiveStaleDays;
        const scopeModelId = this.EffectiveModelId;

        if (!provider) {
            this.Summary = ComputeSignalHealthSummary({
                factors: [],
                maxItems,
                degradedOnly,
                staleDays,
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
            const scopedFilter = scopeModelId ? `ScoreModelID = ${quoteUuidLiteral(scopeModelId)}` : undefined;

            await SonarEngineBase.Instance.Config(false, provider.CurrentUser, provider);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!this.canReadEntity(provider, SONAR_ENTITY_FACTORS, provider.CurrentUser)) {
                this.Summary = ComputeSignalHealthSummary({
                    factors: [],
                    maxItems,
                    degradedOnly,
                    staleDays,
                    scopeModelId,
                    hasLoadedOnce: true,
                });
                return;
            }

            const { factors, modelNamesById } = this.buildTaxonomySnapshot();
            const contributionScope = this.buildScopedContributionFilters(scopeModelId, factors);
            const { recomputeRuns, contributions } = await this.loadTelemetryRows(
                provider,
                scopedFilter,
                contributionScope,
            );
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            this.Summary = ComputeSignalHealthSummary({
                factors,
                recomputeRuns,
                contributions,
                modelNamesById,
                scopeModelId,
                maxItems,
                degradedOnly,
                staleDays,
                hasLoadedOnce: true,
            });
            this.ErrorMessage = null;
        } catch (err) {
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }
            const message = err instanceof Error ? err.message : 'Unable to load Sonar signal health.';
            this.ErrorMessage = message;
            this.Summary = ComputeSignalHealthSummary({
                factors: [],
                maxItems,
                degradedOnly,
                staleDays,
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

    /** Routes an upward open-record intent when the operator selects a signal row. */
    public OnOpenSignal(signal: SonarSignalHealthItem): void {
        this.openEntityRecord(SONAR_ENTITY_FACTORS, signal.FactorId);
    }

    private _widgetHostPropsOrSettingsNumber(key: string, fallback: number): number {
        const candidates = [
            this.WidgetHostProps?.userSettings?.[key],
            this.userSettings?.[key],
            fallback,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'number' && Number.isFinite(candidate)) {
                return candidate;
            }
        }
        return fallback;
    }

    private buildTaxonomySnapshot(): {
        factors: SignalFactorRow[];
        modelNamesById: Map<string, string>;
    } {
        const modelNamesById = new Map<string, string>();
        for (const model of SonarEngineBase.Instance.ScoreModels) {
            modelNamesById.set(normalizeUuid(model.ID), model.Name);
        }

        const factors: SignalFactorRow[] = SonarEngineBase.Instance.Factors.map((factor) => ({
            ID: factor.ID,
            Name: factor.Name,
            Slug: factor.Slug,
            ScoreModelID: factor.ScoreModelID,
            FactorType: factor.FactorType,
            PromotionState: factor.PromotionState,
            IsExpensive: factor.IsExpensive,
            ScoreModel: factor.ScoreModel,
            LastValidatedAt: factor.LastValidatedAt,
        }));

        return { factors, modelNamesById };
    }

    private buildScopedContributionFilters(
        scopeModelId: string | null,
        factors: readonly SignalFactorRow[],
    ): ContributionScopePlan {
        const scopeModelIdNorm = normalizeUuid(scopeModelId);
        if (!scopeModelIdNorm) {
            return { shouldQuery: true, extraFilters: [undefined] };
        }

        // Prefer ModelFactorID bindings from SonarEngineBase when populated so shared factors
        // remain strictly isolated to the scoped model's rubric without raw SQL subqueries.
        const modelFactors = Array.isArray(SonarEngineBase.Instance.ModelFactors)
            ? SonarEngineBase.Instance.ModelFactors
            : [];
        const scopedModelFactorIds: string[] = [];
        const seenModelFactorIds = new Set<string>();
        for (const mf of modelFactors) {
            if (normalizeUuid(mf.ScoreModelID) === scopeModelIdNorm) {
                const normId = normalizeUuid(mf.ID);
                if (normId && !seenModelFactorIds.has(normId)) {
                    seenModelFactorIds.add(normId);
                    scopedModelFactorIds.push(mf.ID);
                }
            }
        }
        if (scopedModelFactorIds.length > 0) {
            const extraFilters = chunkIds(scopedModelFactorIds, CONTRIBUTION_FILTER_CHUNK_SIZE).map(
                (chunk) => `ModelFactorID IN (${chunk.map((id) => quoteUuidLiteral(id)).join(', ')})`,
            );
            return { shouldQuery: true, extraFilters };
        }

        const scopedFactorIds: string[] = [];
        const seenFactorIds = new Set<string>();
        for (const factor of factors) {
            if (normalizeUuid(factor.ScoreModelID) === scopeModelIdNorm) {
                const normId = normalizeUuid(factor.ID);
                if (normId && !seenFactorIds.has(normId)) {
                    seenFactorIds.add(normId);
                    scopedFactorIds.push(factor.ID);
                }
            }
        }
        if (scopedFactorIds.length > 0) {
            const extraFilters = chunkIds(scopedFactorIds, CONTRIBUTION_FILTER_CHUNK_SIZE).map(
                (chunk) => `FactorID IN (${chunk.map((id) => quoteUuidLiteral(id)).join(', ')})`,
            );
            return { shouldQuery: true, extraFilters };
        }

        return { shouldQuery: false, extraFilters: [] };
    }

    private async loadTelemetryRows(
        provider: IMetadataProvider,
        scopedFilter: string | undefined,
        contributionScope: ContributionScopePlan,
    ): Promise<{
        recomputeRuns: SignalRecomputeRunRow[];
        contributions: SignalContributionSampleRow[];
    }> {
        const requests: RunViewParams[] = [];
        const kinds: Array<'runs' | 'contributions'> = [];

        if (this.canReadEntity(provider, SONAR_ENTITY_SCORE_RECOMPUTE_RUNS, provider.CurrentUser)) {
            requests.push({
                EntityName: SONAR_ENTITY_SCORE_RECOMPUTE_RUNS,
                Fields: RECOMPUTE_RUN_FIELDS,
                ExtraFilter: scopedFilter,
                OrderBy: 'StartedAt DESC',
                MaxRows: 50,
                ResultType: 'simple',
            });
            kinds.push('runs');
        }

        if (
            contributionScope.shouldQuery &&
            this.canReadEntity(provider, SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS, provider.CurrentUser)
        ) {
            for (const extraFilter of contributionScope.extraFilters) {
                requests.push({
                    EntityName: SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS,
                    Fields: CONTRIBUTION_SAMPLE_FIELDS,
                    ExtraFilter: extraFilter,
                    OrderBy: '__mj_UpdatedAt DESC',
                    MaxRows: 200,
                    ResultType: 'simple',
                });
                kinds.push('contributions');
            }
        }

        if (requests.length === 0) {
            return { recomputeRuns: [], contributions: [] };
        }

        const rv = RunView.FromMetadataProvider(provider);
        const results = await rv.RunViews<SignalTelemetryRow>(requests, provider.CurrentUser);

        let recomputeRuns: SignalRecomputeRunRow[] = [];
        const contributions: SignalContributionSampleRow[] = [];

        results.forEach((res, idx) => {
            const kind = kinds[idx];
            if (kind === 'runs') {
                if (!res?.Success) {
                    throw new Error(res?.ErrorMessage || 'Unable to load Sonar recompute runs.');
                }
                recomputeRuns = (res.Results ?? []).filter(isSignalRecomputeRunRow);
            } else if (kind === 'contributions' && res?.Success && Array.isArray(res.Results)) {
                contributions.push(...res.Results.filter(isSignalContributionSampleRow));
            }
        });

        return { recomputeRuns, contributions };
    }
}

/**
 * Tree-shaking retention hook ensuring `SonarSignalHealthWidget` remains registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadSonarSignalHealthWidget(): void {
    void SonarSignalHealthWidgetComponent;
}
