import '@angular/compiler';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { EntityInfo, IMetadataProvider, RunViewResult } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ComputeSignalHealthSummary,
    DEFAULT_SIGNAL_HEALTH_MAX_ITEMS,
    DEFAULT_SIGNAL_STALE_DAYS,
    LoadSonarClient,
    LoadSonarSignalHealthWidget,
    MAX_SIGNAL_HEALTH_CAP,
    SONAR_ENTITY_FACTORS,
    SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS,
    SONAR_ENTITY_SCORE_RECOMPUTE_RUNS,
    SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
    SONAR_SIGNAL_HEALTH_WIDGET_METADATA,
    SonarSignalHealthWidgetComponent,
    type SignalContributionSampleRow,
    type SignalFactorRow,
    type SignalRecomputeRunRow,
    type SonarWidgetHostProps,
    type SonarWidgetOpenRecordRequest,
} from '../../public-api';
import { StubSonarWidgetProvider, makeOkRunViewResult } from './__tests__/stub-sonar-widget-provider';

const WIDGETS_DIR = dirname(fileURLToPath(import.meta.url));
const ANGULAR_SRC_DIR = resolve(WIDGETS_DIR, '../..');
const ANGULAR_PKG_DIR = resolve(ANGULAR_SRC_DIR, '..');

const MODEL_ID_1 = '11111111-1111-4111-8111-111111111111';
const MODEL_ID_2 = '22222222-2222-4222-8222-222222222222';
const MODEL_ID_EMPTY = '33333333-3333-4333-8333-333333333333';
const FACTOR_ID_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const FACTOR_ID_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const FACTOR_ID_3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const MODEL_FACTOR_ID_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const MODEL_FACTOR_ID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const MODEL_FACTOR_ID_3 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';

function makeFakeCdr(): ChangeDetectorRef {
    return {
        markForCheck: vi.fn(),
        detach: vi.fn(),
        detectChanges: vi.fn(),
        checkNoChanges: vi.fn(),
        reattach: vi.fn(),
    };
}

function createWidgetInstance(provider?: IMetadataProvider): SonarSignalHealthWidgetComponent {
    const injector = Injector.create({
        providers: [
            { provide: ChangeDetectorRef, useValue: makeFakeCdr() },
            { provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } },
        ],
    });
    const widget = runInInjectionContext(injector, () => new SonarSignalHealthWidgetComponent());
    if (provider) {
        widget.Provider = provider;
    }
    return widget;
}

function createHostProps(overrides: Partial<SonarWidgetHostProps> = {}): SonarWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'sonar-signal-health-placement-1',
        sizeClass: 'md',
        hostContext: {
            applicationName: 'MJExplorer',
            isCompact: false,
        },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn().mockResolvedValue({ success: true }),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(),
        ...overrides,
    };
}

function makeFactor(overrides: Partial<SignalFactorRow> = {}): SignalFactorRow {
    return {
        ID: FACTOR_ID_1,
        Name: 'Executive Sponsor Calls',
        Slug: 'exec_sponsor_calls',
        ScoreModelID: MODEL_ID_1,
        FactorType: 'Declarative',
        PromotionState: null,
        IsExpensive: false,
        ScoreModel: 'Enterprise Account Health',
        LastValidatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        ...overrides,
    };
}

function makeRun(overrides: Partial<SignalRecomputeRunRow> = {}): SignalRecomputeRunRow {
    return {
        ID: 'run-1',
        ScoreModelID: MODEL_ID_1,
        Status: 'Succeeded',
        RecordsScored: 120,
        DurationMs: 1450,
        ErrorsJSON: null,
        ScoreModel: 'Enterprise Account Health',
        StartedAt: new Date(Date.now() - 3600_000).toISOString(),
        CompletedAt: new Date(Date.now() - 3598_550).toISOString(),
        ...overrides,
    };
}

function stubSonarTaxonomy(
    factors: SignalFactorRow[] = [],
    modelFactors: Array<{ ID: string; ScoreModelID: string; FactorID: string }> = [],
): void {
    vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
    vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
        { ID: MODEL_ID_1, Name: 'Enterprise Account Health' } as never,
        { ID: MODEL_ID_2, Name: 'Partner Renewal Pulse' } as never,
    ]);
    vi.spyOn(SonarEngineBase.Instance, 'Factors', 'get').mockReturnValue(factors as never);
    vi.spyOn(SonarEngineBase.Instance, 'ModelFactors', 'get').mockReturnValue(modelFactors as never);
}

describe('SonarSignalHealthWidgetComponent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers under BaseDashboardPart, retains registration in LoadSonarClient(), and appears in DiscoverCompiledWidgets', () => {
        LoadSonarSignalHealthWidget();
        LoadSonarClient();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SonarSignalHealthWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find(
            (w) => w.CompiledWidgetClassName === SONAR_SIGNAL_HEALTH_WIDGET_CLASS,
        );
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-signal');
        expect(match?.SupportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
    });

    it('exposes complete WidgetDiscoveryMetadata with required surfaces, icon, sourceApp, kind, and defaultSpan', () => {
        const meta = SonarSignalHealthWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(SONAR_SIGNAL_HEALTH_WIDGET_METADATA);
        expect(meta.id).toBe('SonarSignalHealthWidget');
        expect(meta.WidgetId).toBe('SonarSignalHealthWidget');
        expect(meta.Name).toBe('SonarSignalHealthWidget');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.classRegistrationKey).toBe('SonarSignalHealthWidget');
        expect(meta.CompiledWidgetClassName).toBe('SonarSignalHealthWidget');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
        expect(meta.icon).toBe('fa-solid fa-signal');
        expect(meta.Icon).toBe('fa-solid fa-signal');
        expect(meta.sourceApp).toBe('Sonar');
        expect(meta.title).toBe('Signal Health');
        expect(meta.description.length).toBeGreaterThan(10);
        expect(meta.category).toBe('Signals & Monitoring');
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.DefaultColSpan).toBe(6);
        expect(meta.DefaultRowSpan).toBe(2);
        expect(meta.SettingsSchema?.properties['modelId']).toBeDefined();
        expect(meta.SettingsSchema?.properties['maxItems']).toBeDefined();
        expect(meta.SettingsSchema?.properties['degradedOnly']).toBeDefined();
        expect(meta.SettingsSchema?.properties['staleDays']).toBeDefined();
    });

    it('implements WidgetHostProps, detects compact tray surfaces, and routes open-record intents to Factors', async () => {
        const factors = [
            makeFactor({ ID: FACTOR_ID_1, Name: 'Product Logins' }),
            makeFactor({
                ID: FACTOR_ID_2,
                Name: 'Sentiment Score',
                FactorType: 'ActionBacked',
                PromotionState: 'InReview',
            }),
        ];
        stubSonarTaxonomy(factors);
        const onOpenRecord = vi.fn();

        const provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                expect(params.ResultType).toBe('simple');
                if (params.EntityName === SONAR_ENTITY_SCORE_RECOMPUTE_RUNS) {
                    return makeOkRunViewResult<Record<string, unknown>>([makeRun()]);
                }
                if (params.EntityName === SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        { FactorID: FACTOR_ID_1, HadData: true, MissingDataApplied: false },
                        { FactorID: FACTOR_ID_1, HadData: true, MissingDataApplied: false },
                    ]);
                }
                return makeOkRunViewResult<Record<string, unknown>>([]);
            }),
        );

        const widget = createWidgetInstance(provider);
        const asHostProps: SonarWidgetHostProps = widget;
        expect(asHostProps.componentRole).toBe('widget');

        widget.WidgetHostProps = createHostProps({
            surface: 'tray',
            sizeClass: 'sm',
            hostContext: { isCompact: true },
            userSettings: { maxItems: 5, staleDays: 14 },
            onOpenRecord,
        });

        expect(widget.IsCompactSurface).toBe(true);
        expect(widget.EffectiveMaxItems).toBe(5);
        expect(widget.EffectiveStaleDays).toBe(14);

        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.IsLoading).toBe(false);
        expect(widget.Summary.TotalCount).toBe(2);
        expect(widget.Summary.HealthyCount).toBe(1);
        expect(widget.Summary.DegradedCount).toBe(1);
        expect(widget.Summary.HealthPercent).toBe(50);

        // Warning/degraded signals sort ahead of healthy ones
        expect(widget.Summary.VisibleSignals[0]?.FactorId).toBe(FACTOR_ID_2);
        expect(widget.Summary.VisibleSignals[0]?.Severity).toBe('warning');
        expect(widget.Summary.VisibleSignals[1]?.FactorId).toBe(FACTOR_ID_1);
        expect(widget.Summary.VisibleSignals[1]?.Severity).toBe('healthy');

        widget.OnOpenSignal(widget.Summary.VisibleSignals[0]!);
        const calls = onOpenRecord.mock.calls.map((c) => c[0] as SonarWidgetOpenRecordRequest);
        expect(calls).toEqual([
            {
                entityName: SONAR_ENTITY_FACTORS,
                primaryKey: [{ fieldName: 'ID', value: FACTOR_ID_2 }],
                openMode: 'default',
            },
        ]);
    });

    it('batches RunViews with ResultType simple, explicit Fields, modelId scope, and degradedOnly filter', async () => {
        const factors = [
            makeFactor({ ID: FACTOR_ID_1, Name: 'Healthy Signal', ScoreModelID: MODEL_ID_2 }),
            makeFactor({
                ID: FACTOR_ID_2,
                Name: 'Draft Action Signal',
                ScoreModelID: MODEL_ID_2,
                FactorType: 'ActionBacked',
                PromotionState: 'Draft',
            }),
            makeFactor({ ID: FACTOR_ID_3, Name: 'Other Model Signal', ScoreModelID: MODEL_ID_1 }),
        ];
        stubSonarTaxonomy(factors);

        const provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                if (params.EntityName === SONAR_ENTITY_SCORE_RECOMPUTE_RUNS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        makeRun({ ScoreModelID: MODEL_ID_2, Status: 'Succeeded' }),
                    ]);
                }
                return makeOkRunViewResult<Record<string, unknown>>([]);
            }),
        );

        const widget = createWidgetInstance(provider);
        widget.WidgetHostProps = createHostProps({
            userSettings: {
                modelId: MODEL_ID_2,
                degradedOnly: true,
                maxItems: 4,
            },
        });

        await widget.loadContent();

        const batch = provider.RecordedBatches[0] ?? [];
        expect(batch).toHaveLength(2);
        expect(batch[0]?.EntityName).toBe(SONAR_ENTITY_SCORE_RECOMPUTE_RUNS);
        expect(batch[0]?.ResultType).toBe('simple');
        expect(batch[0]?.ExtraFilter).toBe(`ScoreModelID = '${MODEL_ID_2}'`);
        expect(batch[0]?.Fields).toEqual([
            'ID',
            'ScoreModelID',
            'Status',
            'StartedAt',
            'CompletedAt',
            'RecordsScored',
            'DurationMs',
            'ErrorsJSON',
            'ScoreModel',
        ]);
        expect(batch[1]?.EntityName).toBe(SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS);
        expect(batch[1]?.ResultType).toBe('simple');
        expect(batch[1]?.ExtraFilter).toBe(`FactorID IN ('${FACTOR_ID_1}', '${FACTOR_ID_2}')`);

        expect(widget.Summary.TotalCount).toBe(2);
        expect(widget.Summary.DegradedCount).toBe(1);
        expect(widget.Summary.VisibleSignals).toHaveLength(1);
        expect(widget.Summary.VisibleSignals[0]?.FactorId).toBe(FACTOR_ID_2);
    });

    it('scopes Score Factor Contributions by ModelFactorID when ModelFactors exist and skips contribution query when scoped model has no factors', async () => {
        const factors = [
            makeFactor({ ID: FACTOR_ID_1, Name: 'Model 2 Signal A', ScoreModelID: MODEL_ID_2 }),
            makeFactor({ ID: FACTOR_ID_2, Name: 'Model 2 Signal B', ScoreModelID: MODEL_ID_2 }),
            makeFactor({ ID: FACTOR_ID_3, Name: 'Model 1 Signal C', ScoreModelID: MODEL_ID_1 }),
        ];
        const modelFactors = [
            { ID: MODEL_FACTOR_ID_1, ScoreModelID: MODEL_ID_2, FactorID: FACTOR_ID_1 },
            { ID: MODEL_FACTOR_ID_2, ScoreModelID: MODEL_ID_2, FactorID: FACTOR_ID_2 },
            { ID: MODEL_FACTOR_ID_3, ScoreModelID: MODEL_ID_1, FactorID: FACTOR_ID_3 },
        ];
        stubSonarTaxonomy(factors, modelFactors);

        const provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                if (params.EntityName === SONAR_ENTITY_SCORE_RECOMPUTE_RUNS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        makeRun({ ScoreModelID: MODEL_ID_2, Status: 'Succeeded' }),
                    ]);
                }
                if (params.EntityName === SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        { FactorID: FACTOR_ID_1, HadData: true, MissingDataApplied: false },
                    ]);
                }
                return makeOkRunViewResult<Record<string, unknown>>([]);
            }),
        );

        // 1. Scoped model with ModelFactors uses ModelFactorID IN (...)
        const scopedWidget = createWidgetInstance(provider);
        scopedWidget.ModelID = MODEL_ID_2;
        await scopedWidget.loadContent();

        const scopedBatch = provider.RecordedBatches[0] ?? [];
        expect(scopedBatch).toHaveLength(2);
        expect(scopedBatch[0]?.ExtraFilter).toBe(`ScoreModelID = '${MODEL_ID_2}'`);
        expect(scopedBatch[1]?.EntityName).toBe(SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS);
        expect(scopedBatch[1]?.ExtraFilter).toBe(
            `ModelFactorID IN ('${MODEL_FACTOR_ID_1}', '${MODEL_FACTOR_ID_2}')`,
        );

        // 2. Unscoped widget leaves both ExtraFilters undefined
        const unscopedWidget = createWidgetInstance(provider);
        await unscopedWidget.loadContent();

        const unscopedBatch = provider.RecordedBatches[1] ?? [];
        expect(unscopedBatch).toHaveLength(2);
        expect(unscopedBatch[0]?.ExtraFilter).toBeUndefined();
        expect(unscopedBatch[1]?.ExtraFilter).toBeUndefined();

        // 3. Scoped model with zero matching factors/modelFactors omits unscoped contribution query
        const emptyModelWidget = createWidgetInstance(provider);
        emptyModelWidget.ModelID = MODEL_ID_EMPTY;
        await emptyModelWidget.loadContent();

        const emptyModelBatch = provider.RecordedBatches[2] ?? [];
        expect(emptyModelBatch).toHaveLength(1);
        expect(emptyModelBatch[0]?.EntityName).toBe(SONAR_ENTITY_SCORE_RECOMPUTE_RUNS);
        expect(emptyModelBatch[0]?.ExtraFilter).toBe(`ScoreModelID = '${MODEL_ID_EMPTY}'`);
    });

    it('handles empty, loading, error, invalid modelId UUID, and RLS CanRead=false states gracefully', async () => {
        stubSonarTaxonomy([]);

        // 1. Empty state
        const emptyProvider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map(() => makeOkRunViewResult([])),
        );
        const emptyWidget = createWidgetInstance(emptyProvider);
        expect(emptyWidget.Summary.HasLoadedOnce).toBe(false);
        await emptyWidget.loadContent();
        expect(emptyWidget.Summary.HasLoadedOnce).toBe(true);
        expect(emptyWidget.Summary.TotalCount).toBe(0);
        expect(emptyWidget.Summary.StatusTone).toBe('neutral');
        expect(emptyWidget.Summary.StatusLabel).toBe('No signals');
        expect(emptyWidget.ErrorMessage).toBeNull();

        // 2. Loading state during in-flight RunViews
        stubSonarTaxonomy([makeFactor()]);
        let resolveBatch!: (value: RunViewResult<Record<string, unknown>>[]) => void;
        const pendingProvider = new StubSonarWidgetProvider(
            () =>
                new Promise((resolvePromise) => {
                    resolveBatch = resolvePromise;
                }),
        );
        const loadingWidget = createWidgetInstance(pendingProvider);
        const loadPromise = loadingWidget.loadContent();
        expect(loadingWidget.IsLoading).toBe(true);
        await vi.waitFor(() => {
            expect(typeof resolveBatch).toBe('function');
        });
        resolveBatch([makeOkRunViewResult([]), makeOkRunViewResult([])]);
        await loadPromise;
        expect(loadingWidget.IsLoading).toBe(false);

        // 3. Error state
        const errorProvider = new StubSonarWidgetProvider(async () => [
            {
                Success: false,
                Results: [],
                RowCount: 0,
                TotalRowCount: 0,
                ExecutionTime: 0,
                ErrorMessage: 'Recompute telemetry query failed',
            },
            makeOkRunViewResult([]),
        ]);
        const errorWidget = createWidgetInstance(errorProvider);
        await errorWidget.loadContent();
        expect(errorWidget.IsLoading).toBe(false);
        expect(errorWidget.ErrorMessage).toBe('Recompute telemetry query failed');
        expect(errorWidget.Summary.TotalCount).toBe(0);

        // 4. Invalid modelId UUID guard
        const badUuidWidget = createWidgetInstance(emptyProvider);
        badUuidWidget.ModelID = "bad-uuid'; DROP TABLE Factor;--";
        await badUuidWidget.loadContent();
        expect(badUuidWidget.ErrorMessage).toContain('Invalid UUID parameter');

        // 5. RLS CanRead = false degrades cleanly to empty without error
        const restrictedEntity = new EntityInfo({
            ID: 'ent-factors',
            Name: SONAR_ENTITY_FACTORS,
        });
        vi.spyOn(restrictedEntity, 'GetUserPermisions').mockReturnValue({
            CanCreate: false,
            CanRead: false,
            CanUpdate: false,
            CanDelete: false,
            RoleName: 'Restricted',
            UserID: 'user-sonar-1',
            EntityID: 'ent-factors',
        });
        const rlsProvider = new StubSonarWidgetProvider(async () => {
            throw new Error('Should not query unreadable entity');
        }, [restrictedEntity]);
        const rlsWidget = createWidgetInstance(rlsProvider);
        await rlsWidget.loadContent();
        expect(rlsWidget.ErrorMessage).toBeNull();
        expect(rlsWidget.Summary.TotalCount).toBe(0);
        expect(rlsProvider.RecordedBatches).toHaveLength(0);
    });

    it('classifies healthy, failed run, low/zero coverage, stale validation, and boundary counts accurately', () => {
        const nowMs = Date.UTC(2026, 10, 29, 12, 0, 0);
        const modelNamesById = new Map([[MODEL_ID_1, 'Enterprise Account Health']]);

        // Healthy
        const healthySummary = ComputeSignalHealthSummary({
            factors: [makeFactor({ ID: FACTOR_ID_1, LastValidatedAt: new Date(nowMs - 5 * 86_400_000) })],
            recomputeRuns: [makeRun({ Status: 'Succeeded' })],
            contributions: [
                { FactorID: FACTOR_ID_1, HadData: true, MissingDataApplied: false },
                { FactorID: FACTOR_ID_1, HadData: true, MissingDataApplied: false },
            ],
            modelNamesById,
            nowMs,
        });
        expect(healthySummary.StatusTone).toBe('success');
        expect(healthySummary.StatusLabel).toBe('All healthy');
        expect(healthySummary.HealthPercent).toBe(100);
        expect(healthySummary.VisibleSignals[0]?.DataCoveragePercent).toBe(100);

        // Failed run + low data + stale validation
        const contributions: SignalContributionSampleRow[] = [
            { FactorID: FACTOR_ID_2, HadData: false, MissingDataApplied: true },
            { FactorID: FACTOR_ID_2, HadData: false, MissingDataApplied: true },
        ];
        const degradedSummary = ComputeSignalHealthSummary({
            factors: [
                makeFactor({ ID: FACTOR_ID_1, Name: 'Signal A' }),
                makeFactor({
                    ID: FACTOR_ID_2,
                    Name: 'Signal B',
                    ScoreModelID: MODEL_ID_2,
                    LastValidatedAt: new Date(nowMs - 45 * 86_400_000),
                }),
                makeFactor({
                    ID: FACTOR_ID_3,
                    Name: 'Signal C',
                    ScoreModelID: MODEL_ID_2,
                    LastValidatedAt: new Date(nowMs - 45 * 86_400_000),
                }),
            ],
            recomputeRuns: [
                makeRun({ ScoreModelID: MODEL_ID_1, Status: 'Failed' }),
                makeRun({ ScoreModelID: MODEL_ID_2, Status: 'Succeeded' }),
            ],
            contributions,
            staleDays: DEFAULT_SIGNAL_STALE_DAYS,
            nowMs,
        });
        expect(degradedSummary.CriticalCount).toBe(2); // Failed run on Model 1 + 0% coverage on Factor 2
        expect(degradedSummary.WarningCount).toBe(1); // Stale validation on Factor 3
        expect(degradedSummary.StatusTone).toBe('error');

        // Boundary caps: maxItems > 25 clamped, invalid <= 0 falls back to default
        const thirtyFactors = Array.from({ length: 30 }, (_, idx) =>
            makeFactor({
                ID: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx + 1).padStart(12, '0')}`,
                Name: `Signal ${String(idx + 1).padStart(2, '0')}`,
            }),
        );
        const clamped = ComputeSignalHealthSummary({ factors: thirtyFactors, maxItems: 100, nowMs });
        expect(clamped.ShowingCount).toBe(MAX_SIGNAL_HEALTH_CAP);
        expect(clamped.HasOverflow).toBe(true);

        const fallback = ComputeSignalHealthSummary({ factors: thirtyFactors, maxItems: 0, nowMs });
        expect(fallback.ShowingCount).toBe(DEFAULT_SIGNAL_HEALTH_MAX_ITEMS);
    });

    it('enforces UI primitives composition, --mj-* design token hygiene, and package constraints', () => {
        const widgetSrc = readFileSync(join(WIDGETS_DIR, 'sonar-signal-health-widget.component.ts'), 'utf8');
        const publicApiSrc = readFileSync(join(ANGULAR_SRC_DIR, 'public-api.ts'), 'utf8');
        const angularPkg = JSON.parse(readFileSync(join(ANGULAR_PKG_DIR, 'package.json'), 'utf8')) as {
            devDependencies: Record<string, string>;
        };

        // Composes all listed ui-primitives-core/angular primitives
        expect(widgetSrc).toContain("from '@memberjunction/ui-primitives-core/angular'");
        expect(widgetSrc).toContain('<mj-surface');
        expect(widgetSrc).toContain('Level="bare"');
        expect(widgetSrc).toContain('[Frameless]="true"');
        expect(widgetSrc).toContain('Padding="none"');
        expect(widgetSrc).toContain('<mj-card');
        expect(widgetSrc).toContain('<mj-stat-tile');
        expect(widgetSrc).toContain('<mj-metric');
        expect(widgetSrc).toContain('<mj-badge');
        expect(widgetSrc).toContain('<mj-row');
        expect(widgetSrc).toContain('<mj-icon');
        expect(widgetSrc).toContain("ResultType: 'simple'");

        // Exported from public-api.ts with zero cross-package re-exports
        expect(publicApiSrc).toContain("export * from './lib/widgets/index'");
        expect(publicApiSrc).toContain('LoadSonarSignalHealthWidget');
        expect(publicApiSrc).not.toMatch(/export\s+[\s\S]*?from\s+['"]@memberjunction\//);

        // Keeps @angular/* devDependencies at caret ^21.1.3
        expect(angularPkg.devDependencies['@angular/compiler']).toBe('^21.1.3');
        expect(angularPkg.devDependencies['@angular/compiler-cli']).toBe('^21.1.3');

        for (const fileName of readdirSync(WIDGETS_DIR)) {
            if (!fileName.endsWith('.ts') || fileName.endsWith('.spec.ts')) continue;
            const src = readFileSync(join(WIDGETS_DIR, fileName), 'utf8');
            expect(src, `${fileName} must not use any`).not.toMatch(/\bany\b/);
            expect(src, `${fileName} must not use unknown`).not.toMatch(/\bunknown\b/);
            expect(src, `${fileName} must not use .Get()/.Set()`).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);
            expect(src, `${fileName} must not use localStorage`).not.toMatch(/\blocalStorage\b|\bsessionStorage\b/);
            expect(src, `${fileName} must not use FA Pro icons`).not.toMatch(
                /\bfa-(?:light|thin|duotone|sharp|kit)\b/,
            );
            expect(src, `${fileName} must not use decorative left borders`).not.toMatch(
                /border-left|border-inline-start/i,
            );
            expect(src, `${fileName} must not hardcode color literals`).not.toMatch(
                /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i,
            );
            expect(src, `${fileName} must not re-export cross-package symbols`).not.toMatch(
                /export\s+[\s\S]*?from\s+['"]@memberjunction\//,
            );
        }
    });
});
