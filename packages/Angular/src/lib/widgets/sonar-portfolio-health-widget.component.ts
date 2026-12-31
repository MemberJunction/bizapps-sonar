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
    type mjBizAppsSonarScoreBandEntity,
    type mjBizAppsSonarScoreEntity,
} from '@mj-biz-apps/sonar-entities';
import {
    BaseSonarWidgetComponent,
    normalizeSonarUuid,
    quoteUuidLiteral,
    SONAR_ENTITY_SCORE_MODELS,
    SONAR_ENTITY_SCORES,
    SONAR_SOURCE_APP,
    SONAR_WIDGET_SHARED_STYLES,
    type SonarPrimitiveTone,
    type SonarWidgetDiscoveryMetadata,
    type SonarWidgetSettingsSchema,
    type SonarWidgetSurface,
} from './sonar-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link SonarPortfolioHealthWidgetComponent}. */
export const SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS = 'SonarPortfolioHealthWidget';

/** Default fetch limit for `MJ_BizApps_Sonar: Scores` aggregation rows. */
export const PORTFOLIO_HEALTH_SCORE_FETCH_LIMIT = 500;

/** Supported host surfaces for {@link SonarPortfolioHealthWidgetComponent}. */
export const SONAR_PORTFOLIO_HEALTH_SUPPORTED_SURFACES: readonly SonarWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const PORTFOLIO_SCORE_FIELDS: string[] = [
    'ID',
    'ScoreModelID',
    'BandID',
    'NormalizedScore',
    'TrendDirection',
    'IsStale',
];

/** Projected simple-object row for `MJ_BizApps_Sonar: Scores` portfolio distribution. */
export type PortfolioScoreRow = Pick<
    mjBizAppsSonarScoreEntity,
    'ID' | 'ScoreModelID' | 'BandID' | 'NormalizedScore' | 'TrendDirection' | 'IsStale'
>;

/** Canonical severity bucket used for token-safe band bar coloring. */
export type PortfolioBandBucket = 'healthy' | 'watch' | 'atrisk' | 'critical' | 'unbanded';

/** Icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
export type PortfolioBandIconName = 'check' | 'info' | 'alert-triangle' | 'circle';

/** One band distribution row displayed in {@link SonarPortfolioHealthWidgetComponent}. */
export interface SonarPortfolioBandItem {
    readonly Key: string;
    readonly BandId: string | null;
    readonly Bucket: PortfolioBandBucket;
    readonly Label: string;
    readonly Count: number;
    readonly Percent: number;
    readonly AverageScore: number | null;
    readonly Tone: SonarPrimitiveTone;
    readonly IconName: PortfolioBandIconName;
    readonly SampleScoreId: string | null;
    readonly TargetModelId: string | null;
}

/** Input accepted by {@link ComputePortfolioHealthSummary}. */
export interface PortfolioHealthComputationInput {
    readonly scores: readonly PortfolioScoreRow[];
    readonly totalRowCount?: number | null;
    readonly bandsById?: ReadonlyMap<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>>;
    readonly modelNamesById?: ReadonlyMap<string, string>;
    readonly scopeModelId?: string | null;
    readonly activeModelCount?: number | null;
    readonly showEmptyBands?: boolean;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic summary view model rendered by {@link SonarPortfolioHealthWidgetComponent}. */
export interface SonarPortfolioHealthSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalScored: number;
    readonly TotalRowCount: number;
    readonly IsSampled: boolean;
    readonly HealthyCount: number;
    readonly HealthyPercent: number | null;
    readonly AtRiskCount: number;
    readonly AtRiskPercent: number | null;
    readonly CriticalCount: number;
    readonly StaleCount: number;
    readonly AverageScore: number | null;
    readonly ActiveModelCount: number | null;
    readonly StatusTone: SonarPrimitiveTone;
    readonly StatusLabel: string;
    readonly ScopeLabel: string | null;
    readonly Bands: readonly SonarPortfolioBandItem[];
}

const PORTFOLIO_HEALTH_SETTINGS_SCHEMA: SonarWidgetSettingsSchema = {
    type: 'object',
    title: 'Portfolio Health Settings',
    properties: {
        modelId: {
            type: 'string',
            title: 'Score Model ID',
            description: 'Optional Score Model UUID to scope band distribution to one model.',
        },
        showEmptyBands: {
            type: 'boolean',
            title: 'Show Empty Bands',
            description: 'Display configured bands even when they currently have zero scored records.',
            default: false,
        },
    },
    additionalProperties: false,
};

const BASE_PORTFOLIO_HEALTH_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
    {
        Name: SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
        Title: 'Portfolio Health',
        Description:
            'Score band distribution, average health score, and at-risk share across active Sonar scoring models.',
        Icon: 'fa-solid fa-layer-group',
        SupportedSurfaces: SONAR_PORTFOLIO_HEALTH_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'modelId',
                type: 'string',
                required: false,
                description: 'Optional Score Model UUID to scope portfolio health to one model.',
            },
            {
                name: 'showEmptyBands',
                type: 'boolean',
                required: false,
                defaultValue: false,
                description: 'Include bands that currently have zero scored records.',
            },
        ],
        SettingsSchema: PORTFOLIO_HEALTH_SETTINGS_SCHEMA,
    },
);

/** Canonical widget discovery metadata descriptor for {@link SonarPortfolioHealthWidgetComponent}. */
export const SONAR_PORTFOLIO_HEALTH_WIDGET_METADATA: SonarWidgetDiscoveryMetadata = {
    ...BASE_PORTFOLIO_HEALTH_DISCOVERY,
    id: SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
    title: 'Portfolio Health',
    description:
        'Score band distribution, average health score, and at-risk share across active Sonar scoring models.',
    category: 'Portfolio & Health',
    icon: 'fa-solid fa-layer-group',
    sourceApp: SONAR_SOURCE_APP,
    kind: 'compiled-angular',
    classRegistrationKey: SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
    supportedSurfaces: SONAR_PORTFOLIO_HEALTH_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
};

const BUCKET_ORDER: readonly PortfolioBandBucket[] = ['healthy', 'watch', 'atrisk', 'critical', 'unbanded'];

const BUCKET_LABELS: Readonly<Record<PortfolioBandBucket, string>> = {
    healthy: 'Healthy',
    watch: 'Watch',
    atrisk: 'At Risk',
    critical: 'Critical',
    unbanded: 'Unbanded',
};

const BUCKET_TONES: Readonly<Record<PortfolioBandBucket, SonarPrimitiveTone>> = {
    healthy: 'success',
    watch: 'info',
    atrisk: 'warning',
    critical: 'error',
    unbanded: 'neutral',
};

const BUCKET_ICONS: Readonly<Record<PortfolioBandBucket, PortfolioBandIconName>> = {
    healthy: 'check',
    watch: 'info',
    atrisk: 'alert-triangle',
    critical: 'alert-triangle',
    unbanded: 'circle',
};

function bucketFromBand(
    band: Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'> | undefined,
    severitiesBySet: ReadonlyMap<string, readonly number[]>,
): PortfolioBandBucket {
    if (!band) {
        return 'unbanded';
    }
    const labelLower = (band.Label ?? '').toLowerCase();
    if (labelLower.includes('critical')) return 'critical';
    if (labelLower.includes('risk')) return 'atrisk';
    if (labelLower.includes('healthy')) return 'healthy';
    if (labelLower.includes('watch')) return 'watch';

    const setSeverities = severitiesBySet.get(normalizeSonarUuid(band.BandSetID)) ?? [];
    if (setSeverities.length <= 1) {
        return 'healthy';
    }
    const rank = setSeverities.indexOf(band.Severity);
    if (rank < 0) {
        return 'watch';
    }
    const scaled = Math.round((rank / (setSeverities.length - 1)) * 3);
    const scale: readonly PortfolioBandBucket[] = ['healthy', 'watch', 'atrisk', 'critical'];
    return scale[Math.min(Math.max(scaled, 0), 3)] ?? 'watch';
}

function buildSortedSeveritiesBySet(
    bandsById:
        | ReadonlyMap<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>>
        | undefined,
): Map<string, number[]> {
    const raw = new Map<string, Set<number>>();
    if (!bandsById) {
        return new Map();
    }
    for (const band of bandsById.values()) {
        const setKey = normalizeSonarUuid(band.BandSetID);
        if (!setKey) continue;
        const set = raw.get(setKey) ?? new Set<number>();
        set.add(band.Severity);
        raw.set(setKey, set);
    }
    const sorted = new Map<string, number[]>();
    for (const [setKey, values] of raw) {
        sorted.set(
            setKey,
            [...values].sort((a, b) => a - b),
        );
    }
    return sorted;
}

interface BandAccumulator {
    key: string;
    bandId: string | null;
    bucket: PortfolioBandBucket;
    label: string;
    severity: number;
    count: number;
    scoreSum: number;
    scoreCount: number;
    sampleScoreId: string | null;
    targetModelId: string | null;
}

/**
 * Pure deterministic band distribution summary for {@link SonarPortfolioHealthWidgetComponent}.
 */
export function ComputePortfolioHealthSummary(
    input: PortfolioHealthComputationInput,
): SonarPortfolioHealthSummary {
    const scopeModelIdNorm = normalizeSonarUuid(input.scopeModelId);
    const scopedScores = input.scores.filter(
        (s) => !scopeModelIdNorm || normalizeSonarUuid(s.ScoreModelID) === scopeModelIdNorm,
    );
    const severitiesBySet = buildSortedSeveritiesBySet(input.bandsById);

    const referencedBandSets = new Set<string>();
    for (const row of scopedScores) {
        if (!row.BandID) continue;
        const band = input.bandsById?.get(normalizeSonarUuid(row.BandID));
        if (band?.BandSetID) {
            referencedBandSets.add(normalizeSonarUuid(band.BandSetID));
        }
    }
    const useExactBands = Boolean(scopeModelIdNorm) || referencedBandSets.size <= 1;

    const accumulators = new Map<string, BandAccumulator>();
    if (input.showEmptyBands && useExactBands && input.bandsById) {
        const targetSetId = referencedBandSets.size === 1 ? [...referencedBandSets][0] : null;
        for (const band of input.bandsById.values()) {
            const setKey = normalizeSonarUuid(band.BandSetID);
            if (targetSetId && setKey !== targetSetId) continue;
            if (!targetSetId && severitiesBySet.size > 1) continue;
            const key = normalizeSonarUuid(band.ID);
            accumulators.set(key, {
                key,
                bandId: band.ID,
                bucket: bucketFromBand(band, severitiesBySet),
                label: band.Label,
                severity: band.Severity,
                count: 0,
                scoreSum: 0,
                scoreCount: 0,
                sampleScoreId: null,
                targetModelId: input.scopeModelId ?? null,
            });
        }
    }

    let totalScoreSum = 0;
    let totalScoreCount = 0;
    let healthyCount = 0;
    let atRiskCount = 0;
    let criticalCount = 0;
    let staleCount = 0;

    for (const row of scopedScores) {
        const band = row.BandID ? input.bandsById?.get(normalizeSonarUuid(row.BandID)) : undefined;
        const bucket = bucketFromBand(band, severitiesBySet);
        const key = useExactBands ? (band ? normalizeSonarUuid(band.ID) : 'unbanded') : bucket;
        const label = useExactBands ? (band?.Label ?? 'Unbanded') : BUCKET_LABELS[bucket];
        const severity = band?.Severity ?? BUCKET_ORDER.indexOf(bucket) + 1;

        const acc = accumulators.get(key) ?? {
            key,
            bandId: useExactBands ? (band?.ID ?? null) : null,
            bucket,
            label,
            severity,
            count: 0,
            scoreSum: 0,
            scoreCount: 0,
            sampleScoreId: null,
            targetModelId: input.scopeModelId ?? row.ScoreModelID,
        };
        acc.count += 1;
        if (acc.sampleScoreId === null && row.ID) {
            acc.sampleScoreId = row.ID;
        }
        if (typeof row.NormalizedScore === 'number' && Number.isFinite(row.NormalizedScore)) {
            acc.scoreSum += row.NormalizedScore;
            acc.scoreCount += 1;
            totalScoreSum += row.NormalizedScore;
            totalScoreCount += 1;
        }
        accumulators.set(key, acc);

        if (bucket === 'healthy') healthyCount += 1;
        if (bucket === 'atrisk' || bucket === 'critical') atRiskCount += 1;
        if (bucket === 'critical') criticalCount += 1;
        if (row.IsStale) staleCount += 1;
    }

    const totalScored = scopedScores.length;
    const totalRowCount =
        typeof input.totalRowCount === 'number' && input.totalRowCount >= totalScored
            ? input.totalRowCount
            : totalScored;
    const isSampled = totalRowCount > totalScored;

    const healthyPercent = totalScored > 0 ? Math.round((healthyCount / totalScored) * 100) : null;
    const atRiskPercent = totalScored > 0 ? Math.round((atRiskCount / totalScored) * 100) : null;
    const averageScore = totalScoreCount > 0 ? Math.round(totalScoreSum / totalScoreCount) : null;

    const bands: SonarPortfolioBandItem[] = [...accumulators.values()]
        .filter((acc) => input.showEmptyBands || acc.count > 0)
        .sort((a, b) => {
            const bucketDiff = BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket);
            if (bucketDiff !== 0) return bucketDiff;
            return a.severity - b.severity || a.label.localeCompare(b.label);
        })
        .map((acc) => ({
            Key: acc.key,
            BandId: acc.bandId,
            Bucket: acc.bucket,
            Label: acc.label,
            Count: acc.count,
            Percent: totalScored > 0 ? Math.round((acc.count / totalScored) * 100) : 0,
            AverageScore: acc.scoreCount > 0 ? Math.round(acc.scoreSum / acc.scoreCount) : null,
            Tone: BUCKET_TONES[acc.bucket],
            IconName: BUCKET_ICONS[acc.bucket],
            SampleScoreId: acc.sampleScoreId,
            TargetModelId: acc.targetModelId,
        }));

    let statusTone: SonarPrimitiveTone = 'neutral';
    let statusLabel = 'No scores';
    if (totalScored > 0) {
        if (criticalCount > 0) {
            statusTone = 'error';
            statusLabel = `${criticalCount} critical`;
        } else if (healthyPercent !== null && healthyPercent < 40) {
            statusTone = 'error';
            statusLabel = `${healthyPercent}% healthy`;
        } else if (atRiskCount > 0) {
            statusTone = 'warning';
            statusLabel = `${atRiskPercent ?? 0}% at risk`;
        } else {
            statusTone = 'success';
            statusLabel = `${healthyPercent ?? 0}% healthy`;
        }
    }

    const scopeLabel =
        scopeModelIdNorm && input.modelNamesById?.get(scopeModelIdNorm)
            ? (input.modelNamesById.get(scopeModelIdNorm) ?? null)
            : null;

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalScored: totalScored,
        TotalRowCount: totalRowCount,
        IsSampled: isSampled,
        HealthyCount: healthyCount,
        HealthyPercent: healthyPercent,
        AtRiskCount: atRiskCount,
        AtRiskPercent: atRiskPercent,
        CriticalCount: criticalCount,
        StaleCount: staleCount,
        AverageScore: averageScore,
        ActiveModelCount: input.activeModelCount ?? null,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        ScopeLabel: scopeLabel,
        Bands: bands,
    };
}

/**
 * Compiled Angular dashboard widget presenting Sonar portfolio score band distribution
 * across `home`, `dashboard`, and `desktop-widget` surfaces, composed strictly from
 * `@memberjunction/ui-primitives-core/angular`.
 */
@RegisterClass(BaseDashboardPart, SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'sonar-portfolio-health-widget',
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
            class="sonar-ph-surface"
            [class.sonar-widget-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Portfolio Health"
        >
            <header mjSurfaceHeader class="sonar-widget-header">
                <div class="sonar-widget-title-group">
                    <div class="sonar-widget-title-row">
                        <i class="fa-solid fa-layer-group sonar-widget-title-icon" aria-hidden="true"></i>
                        <h3 class="sonar-widget-title">Portfolio Health</h3>
                        @if ((!IsLoading || Summary.HasLoadedOnce) && !ErrorMessage && Summary.TotalScored > 0) {
                            <mj-badge
                                [Tone]="Summary.StatusTone"
                                Variant="subtle"
                                [Size]="IsCompactSurface ? 'xs' : 'sm'"
                                [Pill]="true"
                                [Dot]="Summary.CriticalCount > 0 || Summary.AtRiskCount > 0"
                                [AriaLabel]="Summary.StatusLabel"
                            >
                                {{ Summary.StatusLabel }}
                            </mj-badge>
                        }
                    </div>
                    @if (!IsCompactSurface) {
                        <span class="sonar-widget-subtitle">
                            @if (Summary.ScopeLabel) {
                                {{ Summary.ScopeLabel }} · Score band distribution
                            } @else if (Summary.IsSampled) {
                                Showing {{ Summary.TotalScored }} of {{ Summary.TotalRowCount }} scored records
                            } @else {
                                Score band distribution across active models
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
                        aria-label="Refresh Portfolio Health"
                        title="Refresh"
                    >
                        <i class="fa-solid fa-rotate-right" [class.fa-spin]="IsLoading" aria-hidden="true"></i>
                    </button>
                </div>
            </header>

            <div mjSurfaceBody class="sonar-ph-body">
                <div class="sonar-ph-kpi-grid" [class.sonar-ph-kpi-grid-compact]="IsCompactSurface">
                    <mj-stat-tile
                        class="sonar-ph-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        Label="Avg Score"
                        [Value]="ErrorMessage ? '—' : Summary.AverageScore !== null ? Summary.AverageScore : '—'"
                        [BadgeText]="ErrorMessage ? 'Unavailable' : Summary.TotalScored > 0 ? Summary.TotalScored + ' scored' : null"
                        [BadgeTone]="ErrorMessage ? 'error' : 'neutral'"
                        BadgeVariant="subtle"
                        IconName="layers"
                        [IconTone]="ErrorMessage ? 'error' : Summary.StatusTone"
                        [AriaLabel]="ErrorMessage ? 'Average score unavailable' : 'Average score: ' + (Summary.AverageScore ?? 'none')"
                    />
                    <mj-stat-tile
                        class="sonar-ph-tile"
                        Level="elevated"
                        Elevation="sm"
                        [Size]="IsCompactSurface ? 'xs' : 'sm'"
                        [Tone]="Summary.HealthyCount > 0 ? 'success' : 'neutral'"
                        Label="Healthy"
                        [Value]="Summary.HealthyPercent !== null ? Summary.HealthyPercent + '%' : '—'"
                        [IconName]="IsCompactSurface ? null : 'check'"
                        [IconTone]="Summary.HealthyCount > 0 ? 'success' : 'neutral'"
                        [AriaLabel]="'Healthy share: ' + (Summary.HealthyPercent ?? 0) + '%'"
                    />
                    @if (!IsCompactSurface) {
                        <mj-stat-tile
                            class="sonar-ph-tile"
                            Level="elevated"
                            Elevation="sm"
                            Size="sm"
                            [Tone]="Summary.CriticalCount > 0 ? 'error' : Summary.AtRiskCount > 0 ? 'warning' : 'neutral'"
                            Label="At Risk"
                            [Value]="Summary.AtRiskCount"
                            IconName="alert-triangle"
                            [IconTone]="Summary.CriticalCount > 0 ? 'error' : Summary.AtRiskCount > 0 ? 'warning' : 'neutral'"
                            [AriaLabel]="'At risk and critical records: ' + Summary.AtRiskCount"
                        />
                    }
                </div>

                <mj-card
                    class="sonar-ph-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    Gap="sm"
                    AriaLabel="Score band distribution"
                >
                    <div mjCardHeader class="sonar-ph-card-header">
                        <span class="sonar-ph-card-title">Band Distribution</span>
                        <div class="sonar-ph-card-header-right">
                            @if (Summary.StaleCount > 0 && !IsCompactSurface) {
                                <mj-badge Tone="warning" Variant="subtle" Size="xs" [Pill]="true">
                                    {{ Summary.StaleCount }} stale
                                </mj-badge>
                            }
                            <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">
                                {{ Summary.TotalRowCount }}
                            </mj-badge>
                        </div>
                    </div>

                    <div mjCardBody class="sonar-ph-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="sonar-widget-skeleton-list" role="status" aria-label="Loading portfolio health">
                                <div class="sonar-widget-skeleton-row"></div>
                                <div class="sonar-widget-skeleton-row"></div>
                                @if (!IsCompactSurface) {
                                    <div class="sonar-widget-skeleton-row"></div>
                                }
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="sonar-ph-error-wrap" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="sonar-ph-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="error" Variant="subtle" Size="xs" [Pill]="true">Error</mj-badge>
                                    </span>
                                </mj-row>
                                <div class="sonar-ph-error-actions">
                                    <button type="button" class="sonar-widget-btn" (click)="loadContent()">Retry</button>
                                </div>
                            </div>
                        } @else if (Summary.Bands.length === 0) {
                            <mj-row Density="sm" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="sonar-ph-state-text">
                                    No scored records found yet. Run a recompute to populate band distribution.
                                </span>
                                <span mjRowTrailing>
                                    <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Empty</mj-badge>
                                </span>
                            </mj-row>
                        } @else {
                            <div
                                class="sonar-ph-bar"
                                role="img"
                                [attr.aria-label]="'Band distribution across ' + Summary.TotalScored + ' scored records'"
                            >
                                @for (band of Summary.Bands; track band.Key) {
                                    @if (band.Count > 0) {
                                        <span
                                            class="sonar-ph-bar-seg"
                                            [attr.data-bucket]="band.Bucket"
                                            [style.flex-grow]="band.Count"
                                            [title]="band.Label + ': ' + band.Count + ' (' + band.Percent + '%)'"
                                        ></span>
                                    }
                                }
                            </div>

                            <div class="sonar-ph-list">
                                @for (band of Summary.Bands; track band.Key) {
                                    <mj-row
                                        class="sonar-ph-row"
                                        [attr.data-band-key]="band.Key"
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="Boolean(band.TargetModelId || band.SampleScoreId)"
                                        [Tone]="band.Tone"
                                        (AfterSelect)="OnOpenBand(band)"
                                    >
                                        <span mjRowLeading aria-hidden="true">
                                            <mj-icon
                                                [Name]="band.IconName"
                                                [Size]="IsCompactSurface ? 'sm' : 'md'"
                                                [Tone]="band.Tone"
                                                [Decorative]="true"
                                            />
                                        </span>

                                        <div mjRowContent class="sonar-ph-row-content">
                                            <span class="sonar-ph-row-title">{{ band.Label }}</span>
                                            <span class="sonar-ph-row-meta">
                                                <span>{{ band.Count }} record{{ band.Count === 1 ? '' : 's' }}</span>
                                                @if (!IsCompactSurface && band.AverageScore !== null) {
                                                    <span>· Avg {{ band.AverageScore }}</span>
                                                }
                                            </span>
                                        </div>

                                        <div mjRowTrailing class="sonar-ph-row-trailing">
                                            <mj-badge
                                                [Tone]="band.Tone"
                                                Variant="subtle"
                                                Size="xs"
                                                [Dot]="true"
                                                [Pill]="true"
                                            >
                                                {{ band.Percent }}%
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
            .sonar-ph-surface {
                width: 100%;
                height: 100%;
                min-width: 0;
            }

            .sonar-ph-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-3, 0.75rem);
                min-height: 0;
                width: 100%;
            }

            .sonar-widget-compact .sonar-ph-body {
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-ph-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-ph-kpi-grid-compact {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .sonar-ph-tile {
                min-width: 0;
            }

            .sonar-ph-card {
                width: 100%;
                min-width: 0;
            }

            .sonar-ph-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-ph-card-header-right {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
            }

            .sonar-ph-card-title {
                font-size: var(--mj-text-xs, 0.75rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-secondary);
                text-transform: uppercase;
                letter-spacing: 0.03em;
            }

            .sonar-ph-card-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2-5, 0.625rem);
                min-height: 0;
            }

            .sonar-ph-bar {
                display: flex;
                width: 100%;
                height: 0.625rem;
                border-radius: var(--mj-radius-full, 9999px);
                overflow: hidden;
                background: var(--mj-bg-surface-sunken);
                gap: 2px;
            }

            .sonar-ph-bar-seg {
                display: block;
                min-width: 0.25rem;
                height: 100%;
            }

            .sonar-ph-bar-seg[data-bucket='healthy'] {
                background: var(--mj-status-success);
            }

            .sonar-ph-bar-seg[data-bucket='watch'] {
                background: var(--mj-status-info);
            }

            .sonar-ph-bar-seg[data-bucket='atrisk'] {
                background: var(--mj-status-warning);
            }

            .sonar-ph-bar-seg[data-bucket='critical'] {
                background: var(--mj-status-error);
            }

            .sonar-ph-bar-seg[data-bucket='unbanded'] {
                background: var(--mj-border-strong, var(--mj-border-default));
            }

            .sonar-ph-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1-5, 0.375rem);
                max-height: 18rem;
                overflow-y: auto;
            }

            .sonar-ph-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .sonar-ph-row-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .sonar-widget-compact .sonar-ph-row-title {
                font-size: var(--mj-text-xs, 0.75rem);
            }

            .sonar-ph-row-meta {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: var(--mj-space-1, 0.25rem);
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
                font-variant-numeric: tabular-nums;
            }

            .sonar-ph-row-trailing {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                flex-shrink: 0;
                font-variant-numeric: tabular-nums;
            }

            .sonar-ph-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }

            .sonar-ph-error-wrap {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
            }

            .sonar-ph-error-actions {
                display: flex;
                justify-content: flex-end;
            }

            @media (max-width: 640px) {
                .sonar-ph-kpi-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }

                .sonar-ph-kpi-grid > :last-child:nth-child(odd) {
                    grid-column: 1 / -1;
                }
            }

            @media (max-width: 340px) {
                .sonar-ph-kpi-grid,
                .sonar-ph-kpi-grid-compact {
                    grid-template-columns: minmax(0, 1fr);
                }
            }
        `,
    ],
})
export class SonarPortfolioHealthWidgetComponent extends BaseSonarWidgetComponent {
    /** Canonical discovery metadata used by `DiscoverCompiledWidgets` and catalog registries. */
    public static readonly WidgetDiscoveryMetadata: SonarWidgetDiscoveryMetadata =
        SONAR_PORTFOLIO_HEALTH_WIDGET_METADATA;

    @Input() public ModelID: string | null = null;
    @Input() public ShowEmptyBands = false;

    public Summary: SonarPortfolioHealthSummary = ComputePortfolioHealthSummary({
        scores: [],
        hasLoadedOnce: false,
    });

    protected readonly Boolean = Boolean;
    private activeRequestId = 0;

    constructor() {
        super();
    }

    public get EffectiveModelId(): string | null {
        return this.readSettingString('modelId') ?? (this.ModelID?.trim() || null);
    }

    public get EffectiveShowEmptyBands(): boolean {
        return this.readSettingBoolean('showEmptyBands', this.ShowEmptyBands);
    }

    /** Loads Sonar portfolio score distribution via `RunViews` (`ResultType: 'simple'`). */
    public override async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const provider = this.resolveProvider();
        const scopeModelId = this.EffectiveModelId;
        const showEmptyBands = this.EffectiveShowEmptyBands;

        if (!provider) {
            this.Summary = ComputePortfolioHealthSummary({
                scores: [],
                scopeModelId,
                showEmptyBands,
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
            const filterParts: string[] = [];
            if (scopeModelId) {
                filterParts.push(`ScoreModelID = ${quoteUuidLiteral(scopeModelId)}`);
            }

            await SonarEngineBase.Instance.Config(false, provider.CurrentUser, provider);
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!this.canReadEntity(provider, SONAR_ENTITY_SCORES, provider.CurrentUser)) {
                this.Summary = ComputePortfolioHealthSummary({
                    scores: [],
                    scopeModelId,
                    showEmptyBands,
                    hasLoadedOnce: true,
                });
                return;
            }

            const { modelNamesById, bandsById, activeModelIds } = this.buildTaxonomyLookups();
            if (!scopeModelId && modelNamesById.size > 0 && activeModelIds.length === 0) {
                this.Summary = ComputePortfolioHealthSummary({
                    scores: [],
                    bandsById,
                    modelNamesById,
                    activeModelCount: 0,
                    showEmptyBands,
                    hasLoadedOnce: true,
                });
                return;
            }
            if (!scopeModelId && activeModelIds.length > 0) {
                const inList = activeModelIds.map((id) => quoteUuidLiteral(id)).join(', ');
                filterParts.push(`ScoreModelID IN (${inList})`);
            }

            const rv = RunView.FromMetadataProvider(provider);
            const [scoreRes] = await rv.RunViews<PortfolioScoreRow>(
                [
                    {
                        EntityName: SONAR_ENTITY_SCORES,
                        Fields: PORTFOLIO_SCORE_FIELDS,
                        ExtraFilter: filterParts.length > 0 ? filterParts.join(' AND ') : undefined,
                        OrderBy: 'NormalizedScore ASC',
                        MaxRows: PORTFOLIO_HEALTH_SCORE_FETCH_LIMIT,
                        ResultType: 'simple',
                    },
                ],
                provider.CurrentUser,
            );

            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }

            if (!scoreRes?.Success) {
                throw new Error(scoreRes?.ErrorMessage || 'Unable to load Sonar portfolio health.');
            }

            const scores = (scoreRes.Results ?? []) as PortfolioScoreRow[];
            this.Summary = ComputePortfolioHealthSummary({
                scores,
                totalRowCount: scoreRes.TotalRowCount ?? scores.length,
                bandsById,
                modelNamesById,
                scopeModelId,
                activeModelCount: activeModelIds.length,
                showEmptyBands,
                hasLoadedOnce: true,
            });
            this.ErrorMessage = null;
        } catch (err) {
            if (requestId !== this.activeRequestId || this.isDestroyed) {
                return;
            }
            this.ErrorMessage = err instanceof Error ? err.message : 'Unable to load Sonar portfolio health.';
            this.Summary = ComputePortfolioHealthSummary({
                scores: [],
                scopeModelId,
                showEmptyBands,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId && !this.isDestroyed) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Routes an upward open-record intent when an operator selects a band row. */
    public OnOpenBand(band: SonarPortfolioBandItem): void {
        if (this.EffectiveModelId && band.TargetModelId) {
            this.openEntityRecord(SONAR_ENTITY_SCORE_MODELS, band.TargetModelId);
            return;
        }
        if (band.SampleScoreId) {
            this.openEntityRecord(SONAR_ENTITY_SCORES, band.SampleScoreId);
            return;
        }
        if (band.TargetModelId) {
            this.openEntityRecord(SONAR_ENTITY_SCORE_MODELS, band.TargetModelId);
        }
    }

    private buildTaxonomyLookups(): {
        modelNamesById: Map<string, string>;
        bandsById: Map<string, Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>>;
        activeModelIds: string[];
    } {
        const modelNamesById = new Map<string, string>();
        const activeModelIds: string[] = [];
        for (const model of SonarEngineBase.Instance.ScoreModels) {
            modelNamesById.set(normalizeSonarUuid(model.ID), model.Name);
            if (model.Status === 'Active') {
                activeModelIds.push(model.ID);
            }
        }

        const bandsById = new Map<
            string,
            Pick<mjBizAppsSonarScoreBandEntity, 'ID' | 'BandSetID' | 'Label' | 'Severity'>
        >();
        for (const band of SonarEngineBase.Instance.ScoreBands) {
            bandsById.set(normalizeSonarUuid(band.ID), {
                ID: band.ID,
                BandSetID: band.BandSetID,
                Label: band.Label,
                Severity: band.Severity,
            });
        }

        return { modelNamesById, bandsById, activeModelIds };
    }
}

/**
 * Tree-shaking retention hook ensuring `SonarPortfolioHealthWidget` remains registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadSonarPortfolioHealthWidget(): void {
    void SonarPortfolioHealthWidgetComponent;
}
