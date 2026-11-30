import '@angular/compiler';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import {
    DatasetResultType,
    DatasetStatusResultType,
    EntityInfo,
    EntityRecordNameResult,
    ILocalStorageProvider,
    IMetadataProvider,
    InMemoryLocalStorageProvider,
    PotentialDuplicateResponse,
    ProviderBase,
    ProviderType,
    RecordDependency,
    RecordMergeResult,
    RunQueryResult,
    RunViewParams,
    RunViewResult,
    ScoredCandidate,
    TransactionGroupBase,
    UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ComputeActiveAlertsSummary,
    DEFAULT_ACTIVE_ALERTS_MAX_ITEMS,
    LoadSonarActiveAlertsWidget,
    LoadSonarClient,
    MAX_ACTIVE_ALERTS_CAP,
    SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
    SONAR_ACTIVE_ALERTS_WIDGET_METADATA,
    SONAR_ENTITY_SCORE_BAND_TRANSITIONS,
    SONAR_ENTITY_SCORES,
    SonarActiveAlertsWidgetComponent,
    type ScoreBandTransitionRow,
    type SonarWidgetHostProps,
    type SonarWidgetOpenRecordRequest,
} from '../../public-api';

const WIDGETS_DIR = dirname(fileURLToPath(import.meta.url));
const ANGULAR_SRC_DIR = resolve(WIDGETS_DIR, '../..');

const MODEL_ID_1 = '11111111-1111-4111-8111-111111111111';
const MODEL_ID_2 = '22222222-2222-4222-8222-222222222222';
const BAND_SET_ID = '33333333-3333-4333-8333-333333333333';
const BAND_HEALTHY_ID = '44444444-4444-4444-8444-444444444401';
const BAND_WATCH_ID = '44444444-4444-4444-8444-444444444402';
const BAND_ATRISK_ID = '44444444-4444-4444-8444-444444444403';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';
const ANCHOR_ENTITY_ID = '55555555-5555-4555-8555-555555555555';

type RunViewsBatchHandler = (params: RunViewParams[]) => Promise<RunViewResult<Record<string, unknown>>[]>;

class StubSonarWidgetProvider extends ProviderBase {
    private readonly fakeUser: UserInfo;
    private readonly localStorage = new InMemoryLocalStorageProvider();
    private readonly runViewsHandler: RunViewsBatchHandler;
    private readonly fakeEntities: EntityInfo[];
    public readonly RecordedBatches: RunViewParams[][] = [];

    public constructor(
        runViewsHandler: RunViewsBatchHandler,
        entities: EntityInfo[] = [],
        userId = 'user-sonar-1',
    ) {
        super();
        this.fakeUser = new UserInfo(undefined, { ID: userId, Name: 'Sonar Operator', Email: 'ops@sonar.local' });
        this.runViewsHandler = runViewsHandler;
        this.fakeEntities = entities;
    }

    protected get AllowRefresh(): boolean {
        return false;
    }

    public get ProviderType(): ProviderType {
        return 'Network';
    }

    public get DatabaseConnection(): Record<string, never> {
        return {};
    }

    public get InstanceConnectionString(): string {
        return 'stub://sonar-alerts-widget-test';
    }

    public get LocalStorageProvider(): ILocalStorageProvider {
        return this.localStorage;
    }

    protected get Metadata(): IMetadataProvider {
        return this;
    }

    public override get CurrentUser(): UserInfo {
        return this.fakeUser;
    }

    public override get Entities(): EntityInfo[] {
        return this.fakeEntities;
    }

    public override EntityByName(entityName: string): EntityInfo {
        if (this.fakeEntities.length > 0) {
            const found = this.fakeEntities.find(
                (e) => e.Name.trim().toLowerCase() === entityName.trim().toLowerCase(),
            );
            if (found) {
                return found;
            }
        }
        return new EntityInfo({ ID: `stub-${entityName}`, Name: entityName });
    }

    protected async GetCurrentUser(): Promise<UserInfo> {
        return this.fakeUser;
    }

    protected async InternalGetEntityRecordName(): Promise<string> {
        return '';
    }

    protected async InternalGetEntityRecordNames(): Promise<EntityRecordNameResult[]> {
        return [];
    }

    public async GetRecordFavoriteStatus(): Promise<boolean> {
        return false;
    }

    public async SetRecordFavoriteStatus(): Promise<void> {}

    protected async InternalRunView<T = Record<string, unknown>>(params: RunViewParams): Promise<RunViewResult<T>> {
        const [first] = await this.InternalRunViews<T>([params]);
        return first;
    }

    protected async InternalRunViews<T = Record<string, unknown>>(
        params: RunViewParams[],
    ): Promise<RunViewResult<T>[]> {
        this.RecordedBatches.push(params);
        const results = await this.runViewsHandler(params);
        return results.map((res) => ({
            ...res,
            Results: res.Results as T[],
        }));
    }

    protected async InternalRunQuery(): Promise<RunQueryResult> {
        return {
            Success: true,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 0,
            ErrorMessage: '',
            QueryID: '',
            QueryName: '',
        };
    }

    protected async InternalRunQueries(): Promise<RunQueryResult[]> {
        return [];
    }

    protected async searchEntitiesSemanticPass(): Promise<ScoredCandidate[]> {
        return [];
    }

    protected async InternalExecuteQueryFromSpec(): Promise<RunQueryResult> {
        throw new Error('Not supported in stub provider.');
    }

    public async GetRecordDependencies(): Promise<RecordDependency[]> {
        return [];
    }

    public async GetRecordDuplicates(): Promise<PotentialDuplicateResponse> {
        return new PotentialDuplicateResponse();
    }

    public async MergeRecords(): Promise<RecordMergeResult> {
        return new RecordMergeResult();
    }

    public async GetDatasetByName(): Promise<DatasetResultType> {
        throw new Error('Not supported in stub provider.');
    }

    public async GetDatasetStatusByName(): Promise<DatasetStatusResultType> {
        throw new Error('Not supported in stub provider.');
    }

    public async CreateTransactionGroup(): Promise<TransactionGroupBase> {
        throw new Error('Not supported in stub provider.');
    }
}

function makeFakeCdr(): ChangeDetectorRef {
    return {
        markForCheck: vi.fn(),
        detach: vi.fn(),
        detectChanges: vi.fn(),
        checkNoChanges: vi.fn(),
        reattach: vi.fn(),
    };
}

function createWidgetInstance(provider?: IMetadataProvider): SonarActiveAlertsWidgetComponent {
    const injector = Injector.create({
        providers: [
            { provide: ChangeDetectorRef, useValue: makeFakeCdr() },
            { provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } },
        ],
    });
    const widget = runInInjectionContext(injector, () => new SonarActiveAlertsWidgetComponent());
    if (provider) {
        widget.Provider = provider;
    }
    return widget;
}

function createHostProps(overrides: Partial<SonarWidgetHostProps> = {}): SonarWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'sonar-alerts-placement-1',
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

function makeTransition(overrides: Partial<ScoreBandTransitionRow> = {}): ScoreBandTransitionRow {
    return {
        ID: 'tr-1',
        ScoreModelID: MODEL_ID_1,
        AnchorRecordID: 'acct-101',
        FromBandID: BAND_WATCH_ID,
        ToBandID: BAND_CRITICAL_ID,
        Direction: 'Worsening',
        OccurredAt: new Date(Date.now() - 12 * 60_000).toISOString(),
        Handled: false,
        ScoreModel: 'Enterprise Account Health',
        ...overrides,
    };
}

function stubSonarTaxonomy(): void {
    vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
    vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
        { ID: MODEL_ID_1, Name: 'Enterprise Account Health' } as never,
        { ID: MODEL_ID_2, Name: 'Partner Renewal Pulse' } as never,
    ]);
    vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
        { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_ID, Label: 'Healthy', Severity: 1 } as never,
        { ID: BAND_WATCH_ID, BandSetID: BAND_SET_ID, Label: 'Watch', Severity: 2 } as never,
        { ID: BAND_ATRISK_ID, BandSetID: BAND_SET_ID, Label: 'At Risk', Severity: 3 } as never,
        { ID: BAND_CRITICAL_ID, BandSetID: BAND_SET_ID, Label: 'Critical', Severity: 4 } as never,
    ]);
}

function makeOkResult<T>(rows: T[]): RunViewResult<T> {
    return {
        Success: true,
        Results: rows,
        RowCount: rows.length,
        TotalRowCount: rows.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
}

describe('SonarActiveAlertsWidgetComponent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers under BaseDashboardPart, retains registration in LoadSonarClient(), and appears in DiscoverCompiledWidgets', () => {
        LoadSonarActiveAlertsWidget();
        LoadSonarClient();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            SONAR_ACTIVE_ALERTS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SonarActiveAlertsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find((w) => w.CompiledWidgetClassName === SONAR_ACTIVE_ALERTS_WIDGET_CLASS);
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-bell');
        expect(match?.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
    });

    it('exposes complete WidgetDiscoveryMetadata with required surfaces, icon, sourceApp, and defaultSpan', () => {
        const meta = SonarActiveAlertsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(SONAR_ACTIVE_ALERTS_WIDGET_METADATA);
        expect(meta.id).toBe('SonarActiveAlertsWidget');
        expect(meta.WidgetId).toBe('SonarActiveAlertsWidget');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.classRegistrationKey).toBe('SonarActiveAlertsWidget');
        expect(meta.CompiledWidgetClassName).toBe('SonarActiveAlertsWidget');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.icon).toBe('fa-solid fa-bell');
        expect(meta.Icon).toBe('fa-solid fa-bell');
        expect(meta.sourceApp).toBe('Sonar');
        expect(meta.title).toBe('Active Alerts');
        expect(meta.description.length).toBeGreaterThan(10);
        expect(meta.category).toBe('Alerts & Monitoring');
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.DefaultColSpan).toBe(6);
        expect(meta.DefaultRowSpan).toBe(2);
        expect(meta.SettingsSchema?.properties['modelId']).toBeDefined();
        expect(meta.SettingsSchema?.properties['maxItems']).toBeDefined();
        expect(meta.SettingsSchema?.properties['includeImproving']).toBeDefined();
    });

    it('implements WidgetHostProps, detects compact surfaces, and routes record-open intents upward', async () => {
        stubSonarTaxonomy();
        const onOpenRecord = vi.fn();
        const transitions = [
            makeTransition({ ID: 'tr-a', AnchorRecordID: 'acct-1', ToBandID: BAND_CRITICAL_ID }),
            makeTransition({
                ID: 'tr-b',
                AnchorRecordID: 'acct-2',
                FromBandID: BAND_HEALTHY_ID,
                ToBandID: BAND_ATRISK_ID,
            }),
        ];

        const provider = new StubSonarWidgetProvider(async (params) => {
            expect(params[0]?.ResultType).toBe('simple');
            if (params[0]?.EntityName === SONAR_ENTITY_SCORE_BAND_TRANSITIONS) {
                return [makeOkResult(transitions)];
            }
            if (params[0]?.EntityName === SONAR_ENTITY_SCORES) {
                return [
                    makeOkResult([
                        {
                            ID: 'score-1',
                            ScoreModelID: MODEL_ID_1,
                            AnchorEntityID: ANCHOR_ENTITY_ID,
                            AnchorRecordID: 'acct-1',
                            NormalizedScore: 24,
                            Delta: -18,
                        },
                    ]),
                ];
            }
            return [makeOkResult([])];
        });

        const widget = createWidgetInstance(provider);
        const asHostProps: SonarWidgetHostProps = widget;
        expect(asHostProps.componentRole).toBe('widget');

        widget.WidgetHostProps = createHostProps({
            surface: 'desktop-widget',
            sizeClass: 'sm',
            hostContext: { isCompact: true },
            userSettings: { maxItems: 5 },
            onOpenRecord,
        });

        expect(widget.IsCompactSurface).toBe(true);
        expect(widget.EffectiveMaxItems).toBe(5);

        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.IsLoading).toBe(false);
        expect(widget.Summary.TotalCount).toBe(2);
        expect(widget.Summary.CriticalCount).toBe(1);
        expect(widget.Summary.WorseningCount).toBe(2);

        const firstAlert = widget.Summary.VisibleAlerts[0]!;
        const secondAlert = widget.Summary.VisibleAlerts[1]!;
        widget.OnOpenAlert(firstAlert);
        widget.OnOpenAlert(secondAlert);

        const calls = onOpenRecord.mock.calls.map((c) => c[0] as SonarWidgetOpenRecordRequest);
        expect(calls).toEqual([
            {
                entityName: SONAR_ENTITY_SCORES,
                primaryKey: [{ fieldName: 'ID', value: 'score-1' }],
                openMode: 'default',
            },
            {
                entityName: SONAR_ENTITY_SCORE_BAND_TRANSITIONS,
                primaryKey: [{ fieldName: 'ID', value: 'tr-b' }],
                openMode: 'default',
            },
        ]);
    });

    it('queries RunView with ResultType simple, explicit Fields, modelId scope, and includeImproving filter', async () => {
        stubSonarTaxonomy();
        const provider = new StubSonarWidgetProvider(async (params) => {
            if (params[0]?.EntityName === SONAR_ENTITY_SCORE_BAND_TRANSITIONS) {
                return [
                    makeOkResult([
                        makeTransition({
                            ID: 'tr-1',
                            ScoreModelID: MODEL_ID_2,
                            Direction: 'Improving',
                            ToBandID: BAND_HEALTHY_ID,
                        }),
                    ]),
                ];
            }
            return [makeOkResult([])];
        });

        const widget = createWidgetInstance(provider);
        widget.WidgetHostProps = createHostProps({
            userSettings: {
                modelId: MODEL_ID_2,
                includeImproving: true,
                maxItems: 4,
            },
        });

        await widget.loadContent();

        const firstCall = provider.RecordedBatches[0]?.[0];
        expect(firstCall?.EntityName).toBe(SONAR_ENTITY_SCORE_BAND_TRANSITIONS);
        expect(firstCall?.ResultType).toBe('simple');
        expect(firstCall?.Fields).toEqual([
            'ID',
            'ScoreModelID',
            'AnchorRecordID',
            'FromBandID',
            'ToBandID',
            'Direction',
            'OccurredAt',
            'Handled',
            'ScoreModel',
        ]);
        expect(firstCall?.ExtraFilter).toContain('Handled = 0');
        expect(firstCall?.ExtraFilter).toContain(`ScoreModelID = '${MODEL_ID_2}'`);
        expect(firstCall?.ExtraFilter).not.toContain("Direction = 'Worsening'");
        expect(widget.Summary.TotalCount).toBe(1);
        expect(widget.Summary.WorseningCount).toBe(0);
        expect(widget.Summary.VisibleAlerts[0]?.Severity).toBe('info');
    });

    it('handles empty, loading, error, invalid modelId UUID, and RLS CanRead=false states gracefully', async () => {
        stubSonarTaxonomy();

        // 1. Empty state
        const emptyProvider = new StubSonarWidgetProvider(async () => [makeOkResult([])]);
        const emptyWidget = createWidgetInstance(emptyProvider);
        expect(emptyWidget.Summary.HasLoadedOnce).toBe(false);
        await emptyWidget.loadContent();
        expect(emptyWidget.Summary.HasLoadedOnce).toBe(true);
        expect(emptyWidget.Summary.TotalCount).toBe(0);
        expect(emptyWidget.Summary.StatusTone).toBe('success');
        expect(emptyWidget.Summary.StatusLabel).toBe('All clear');
        expect(emptyWidget.ErrorMessage).toBeNull();

        // 2. Loading state during in-flight RunViews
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
        resolveBatch([makeOkResult([])]);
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
                ErrorMessage: 'Database connection timed out',
            },
        ]);
        const errorWidget = createWidgetInstance(errorProvider);
        await errorWidget.loadContent();
        expect(errorWidget.IsLoading).toBe(false);
        expect(errorWidget.ErrorMessage).toBe('Database connection timed out');
        expect(errorWidget.Summary.TotalCount).toBe(0);

        // 4. Invalid modelId UUID error guard
        const badUuidWidget = createWidgetInstance(emptyProvider);
        badUuidWidget.ModelID = "not-a-uuid'; DROP TABLE Score;--";
        await badUuidWidget.loadContent();
        expect(badUuidWidget.ErrorMessage).toContain('Invalid UUID parameter');

        // 5. RLS CanRead = false degrades cleanly to empty without error
        const restrictedEntity = new EntityInfo({
            ID: 'ent-transitions',
            Name: SONAR_ENTITY_SCORE_BAND_TRANSITIONS,
        });
        vi.spyOn(restrictedEntity, 'GetUserPermisions').mockReturnValue({
            CanCreate: false,
            CanRead: false,
            CanUpdate: false,
            CanDelete: false,
            RoleName: 'Restricted',
            UserID: 'user-sonar-1',
            EntityID: 'ent-transitions',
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

    it('handles boundary counts (0, 1, exact maxItems, overflow > maxItems, clamped > 25, invalid maxItems)', () => {
        const bandsById = new Map([
            [BAND_HEALTHY_ID, { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_ID, Label: 'Healthy', Severity: 1 }],
            [BAND_WATCH_ID, { ID: BAND_WATCH_ID, BandSetID: BAND_SET_ID, Label: 'Watch', Severity: 2 }],
            [BAND_ATRISK_ID, { ID: BAND_ATRISK_ID, BandSetID: BAND_SET_ID, Label: 'At Risk', Severity: 3 }],
            [BAND_CRITICAL_ID, { ID: BAND_CRITICAL_ID, BandSetID: BAND_SET_ID, Label: 'Critical', Severity: 4 }],
        ]);
        const maxSeverityByBandSetId = new Map([[BAND_SET_ID, 4]]);
        const modelNamesById = new Map([[MODEL_ID_1, 'Enterprise Health']]);

        // 0 items
        const zeroSummary = ComputeActiveAlertsSummary({ transitions: [], bandsById, maxSeverityByBandSetId });
        expect(zeroSummary.TotalCount).toBe(0);
        expect(zeroSummary.ShowingCount).toBe(0);
        expect(zeroSummary.HasOverflow).toBe(false);

        // 1 item (At Risk, non-critical)
        const oneSummary = ComputeActiveAlertsSummary({
            transitions: [makeTransition({ ID: 'tr-1', ToBandID: BAND_ATRISK_ID })],
            bandsById,
            maxSeverityByBandSetId,
            modelNamesById,
        });
        expect(oneSummary.TotalCount).toBe(1);
        expect(oneSummary.CriticalCount).toBe(0);
        expect(oneSummary.WorseningCount).toBe(1);
        expect(oneSummary.StatusTone).toBe('warning');
        expect(oneSummary.StatusLabel).toBe('1 active');

        // Exact maxItems (3) and overflow (10 > 3)
        const tenTransitions = Array.from({ length: 10 }, (_, idx) =>
            makeTransition({
                ID: `tr-${idx + 1}`,
                AnchorRecordID: `acct-${idx + 1}`,
                ToBandID: idx % 2 === 0 ? BAND_CRITICAL_ID : BAND_ATRISK_ID,
                OccurredAt: new Date(Date.now() - idx * 60_000).toISOString(),
            }),
        );
        const exactSummary = ComputeActiveAlertsSummary({
            transitions: tenTransitions.slice(0, 3),
            maxItems: 3,
            bandsById,
            maxSeverityByBandSetId,
        });
        expect(exactSummary.TotalCount).toBe(3);
        expect(exactSummary.ShowingCount).toBe(3);
        expect(exactSummary.HasOverflow).toBe(false);

        const overflowSummary = ComputeActiveAlertsSummary({
            transitions: tenTransitions,
            maxItems: 3,
            bandsById,
            maxSeverityByBandSetId,
        });
        expect(overflowSummary.TotalCount).toBe(10);
        expect(overflowSummary.CriticalCount).toBe(5);
        expect(overflowSummary.ShowingCount).toBe(3);
        expect(overflowSummary.HasOverflow).toBe(true);
        expect(overflowSummary.StatusTone).toBe('error');
        expect(overflowSummary.StatusLabel).toBe('5 critical');

        // Clamped > MAX_ACTIVE_ALERTS_CAP (25) and invalid maxItems <= 0
        const thirtyTransitions = Array.from({ length: 30 }, (_, idx) =>
            makeTransition({ ID: `tr-cap-${idx}`, AnchorRecordID: `acct-cap-${idx}` }),
        );
        const cappedSummary = ComputeActiveAlertsSummary({
            transitions: thirtyTransitions,
            maxItems: 100,
            bandsById,
            maxSeverityByBandSetId,
        });
        expect(cappedSummary.ShowingCount).toBe(MAX_ACTIVE_ALERTS_CAP);

        const defaultFallbackSummary = ComputeActiveAlertsSummary({
            transitions: thirtyTransitions,
            maxItems: -5,
            bandsById,
            maxSeverityByBandSetId,
        });
        expect(defaultFallbackSummary.ShowingCount).toBe(DEFAULT_ACTIVE_ALERTS_MAX_ITEMS);
    });

    it('enforces UI primitives composition, design token hygiene, and forbidden-pattern checks', () => {
        const widgetSrc = readFileSync(join(WIDGETS_DIR, 'sonar-active-alerts-widget.component.ts'), 'utf8');
        const baseSrc = readFileSync(join(WIDGETS_DIR, 'sonar-widget-base.ts'), 'utf8');
        const publicApiSrc = readFileSync(join(ANGULAR_SRC_DIR, 'public-api.ts'), 'utf8');

        // Composes ui-primitives-core/angular and uses bare/frameless/padding-none mj-surface
        expect(widgetSrc).toContain("from '@memberjunction/ui-primitives-core/angular'");
        expect(widgetSrc).toContain('<mj-surface');
        expect(widgetSrc).toContain('Level="bare"');
        expect(widgetSrc).toContain('[Frameless]="true"');
        expect(widgetSrc).toContain('Padding="none"');
        expect(widgetSrc).toContain('<mj-card');
        expect(widgetSrc).toContain('<mj-stat-tile');
        expect(widgetSrc).toContain('<mj-badge');
        expect(widgetSrc).toContain('<mj-row');
        expect(widgetSrc).toContain("ResultType: 'simple'");

        // Exports from public-api.ts with zero cross-package re-exports
        expect(publicApiSrc).toContain("export * from './lib/widgets/index'");
        expect(publicApiSrc).toContain('LoadSonarActiveAlertsWidget');
        expect(publicApiSrc).not.toMatch(/export\s+[\s\S]*?from\s+['"]@memberjunction\//);

        for (const fileName of readdirSync(WIDGETS_DIR)) {
            if (!fileName.endsWith('.ts') || fileName.endsWith('.spec.ts')) continue;
            const src = readFileSync(join(WIDGETS_DIR, fileName), 'utf8');
            expect(src, `${fileName} must not use any`).not.toMatch(/\bany\b/);
            expect(src, `${fileName} must not use localStorage`).not.toMatch(/\blocalStorage\b|\bsessionStorage\b/);
            expect(src, `${fileName} must not use FA Pro icons`).not.toMatch(
                /\bfa-(?:light|thin|duotone|sharp|kit)\b/,
            );
            expect(src, `${fileName} must not use decorative left borders`).not.toMatch(
                /border-left|border-inline-start/i,
            );
            expect(src, `${fileName} must not mention prohibited word`).not.toMatch(/lego/i);
            expect(src, `${fileName} must not hardcode color literals`).not.toMatch(
                /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i,
            );
            expect(src, `${fileName} must not re-export cross-package symbols`).not.toMatch(
                /export\s+[\s\S]*?from\s+['"]@memberjunction\//,
            );
        }
        expect(baseSrc).toContain('SONAR_WIDGET_SHARED_STYLES');
    });
});
