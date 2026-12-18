import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { EntityInfo, IMetadataProvider } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ComputePortfolioHealthSummary,
    LoadSonarClient,
    LoadSonarPortfolioHealthWidget,
    PORTFOLIO_HEALTH_SCORE_FETCH_LIMIT,
    SONAR_ENTITY_SCORE_MODELS,
    SONAR_ENTITY_SCORES,
    SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
    SONAR_PORTFOLIO_HEALTH_WIDGET_METADATA,
    SonarPortfolioHealthWidgetComponent,
    type PortfolioScoreRow,
    type SonarWidgetHostProps,
    type SonarWidgetOpenRecordRequest,
} from '../../public-api';
import {
    StubSonarWidgetProvider,
    makeOkRunViewResult,
    type StubRunViewRow,
} from './__tests__/stub-sonar-widget-provider';

const WIDGETS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT_DIR = resolve(WIDGETS_DIR, '../../../../..');

const MODEL_ID_1 = '11111111-1111-4111-8111-111111111111';
const MODEL_ID_2 = '22222222-2222-4222-8222-222222222222';
const BAND_SET_1 = '33333333-3333-4333-8333-333333333301';
const BAND_SET_2 = '33333333-3333-4333-8333-333333333302';
const BAND_HEALTHY_ID = '44444444-4444-4444-8444-444444444401';
const BAND_WATCH_ID = '44444444-4444-4444-8444-444444444402';
const BAND_ATRISK_ID = '44444444-4444-4444-8444-444444444403';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';
const BAND_SET2_LOW_ID = '44444444-4444-4444-8444-444444444411';
const BAND_SET2_HIGH_ID = '44444444-4444-4444-8444-444444444412';

function makeFakeCdr(): ChangeDetectorRef {
    return {
        markForCheck: vi.fn(),
        detach: vi.fn(),
        detectChanges: vi.fn(),
        checkNoChanges: vi.fn(),
        reattach: vi.fn(),
    };
}

function createWidgetInstance(provider?: IMetadataProvider): SonarPortfolioHealthWidgetComponent {
    const injector = Injector.create({
        providers: [
            { provide: ChangeDetectorRef, useValue: makeFakeCdr() },
            { provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } },
        ],
    });
    const widget = runInInjectionContext(injector, () => new SonarPortfolioHealthWidgetComponent());
    if (provider) {
        widget.Provider = provider;
    }
    return widget;
}

function createHostProps(overrides: Partial<SonarWidgetHostProps> = {}): SonarWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'sonar-portfolio-placement-1',
        sizeClass: 'md',
        hostContext: { applicationName: 'MJExplorer', isCompact: false },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn().mockResolvedValue({ success: true }),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(),
        ...overrides,
    };
}

function stubTaxonomy(): void {
    vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
    vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
        { ID: MODEL_ID_1, Name: 'Account Health', Status: 'Active' } as never,
        { ID: MODEL_ID_2, Name: 'Partner Pulse', Status: 'Draft' } as never,
    ]);
    vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
        { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_1, Label: 'Healthy', Severity: 1 } as never,
        { ID: BAND_WATCH_ID, BandSetID: BAND_SET_1, Label: 'Watch', Severity: 2 } as never,
        { ID: BAND_ATRISK_ID, BandSetID: BAND_SET_1, Label: 'At Risk', Severity: 3 } as never,
        { ID: BAND_CRITICAL_ID, BandSetID: BAND_SET_1, Label: 'Critical', Severity: 4 } as never,
    ]);
}

function makeScore(overrides: Partial<PortfolioScoreRow> = {}): PortfolioScoreRow {
    return {
        ID: 'score-1',
        ScoreModelID: MODEL_ID_1,
        BandID: BAND_HEALTHY_ID,
        NormalizedScore: 84,
        TrendDirection: 'Up',
        IsStale: false,
        ...overrides,
    };
}

interface ComponentMetaEntry {
    fields: {
        Name: string;
        DriverClass: string;
        Type: string;
        Status: string;
        ApprovalStatus: string;
        ExecutionMode: string;
        Icon: string;
        Category: string;
        SupportedSurfaces: string;
        Specification: {
            name: string;
            driverClass: string;
            defaultColSpan: number;
            supportedSurfaces: string[];
        };
    };
    primaryKey: { ID: string };
}

describe('SonarPortfolioHealthWidgetComponent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers under BaseDashboardPart, retains in LoadSonarClient(), and matches .sonar-application.json metadata', () => {
        LoadSonarPortfolioHealthWidget();
        LoadSonarClient();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SonarPortfolioHealthWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find((w) => w.CompiledWidgetClassName === SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS);
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-layer-group');
        expect(match?.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);

        const meta = SonarPortfolioHealthWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(SONAR_PORTFOLIO_HEALTH_WIDGET_METADATA);
        expect(meta.sourceApp).toBe('Sonar');
        expect(meta.category).toBe('Portfolio & Health');
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });

        const appMeta = JSON.parse(
            readFileSync(resolve(REPO_ROOT_DIR, 'metadata/applications/.sonar-application.json'), 'utf8'),
        ) as { relatedEntities: { 'MJ: Components': ComponentMetaEntry[] } };
        const comp = appMeta.relatedEntities['MJ: Components'].find(
            (c) => c.fields.Name === SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS,
        );
        expect(comp).toBeDefined();
        expect(comp?.primaryKey.ID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
        expect(comp?.fields.Type).toBe('Widget');
        expect(comp?.fields.Status).toBe('Published');
        expect(comp?.fields.ApprovalStatus).toBe('Approved');
        expect(comp?.fields.ExecutionMode).toBe('Compiled');
        expect(comp?.fields.DriverClass).toBe(SONAR_PORTFOLIO_HEALTH_WIDGET_CLASS);
        expect(comp?.fields.Icon).toBe(meta.icon);
        expect(comp?.fields.Category).toBe(meta.category);
        expect(comp?.fields.SupportedSurfaces).toBe('home,dashboard,desktop-widget');
        expect(comp?.fields.Specification.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
    });

    it('queries active models with ResultType simple, handles sampling metadata, and routes open intents', async () => {
        stubTaxonomy();
        const onOpenRecord = vi.fn();
        const scores: PortfolioScoreRow[] = [
            makeScore({ ID: 's-1', BandID: BAND_HEALTHY_ID, NormalizedScore: 90 }),
            makeScore({ ID: 's-2', BandID: BAND_ATRISK_ID, NormalizedScore: 45, IsStale: true }),
            makeScore({ ID: 's-3', BandID: BAND_CRITICAL_ID, NormalizedScore: 15 }),
        ];

        const provider = new StubSonarWidgetProvider(async (params) => {
            expect(params[0]?.EntityName).toBe(SONAR_ENTITY_SCORES);
            expect(params[0]?.ResultType).toBe('simple');
            expect(params[0]?.MaxRows).toBe(PORTFOLIO_HEALTH_SCORE_FETCH_LIMIT);
            expect(params[0]?.ExtraFilter).toContain(MODEL_ID_1);
            expect(params[0]?.ExtraFilter).not.toContain(MODEL_ID_2);
            return [
                {
                    ...makeOkRunViewResult<StubRunViewRow>(scores as StubRunViewRow[]),
                    TotalRowCount: 750,
                },
            ];
        });

        const widget = createWidgetInstance(provider);
        widget.WidgetHostProps = createHostProps({ onOpenRecord });
        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.Summary.TotalScored).toBe(3);
        expect(widget.Summary.TotalRowCount).toBe(750);
        expect(widget.Summary.IsSampled).toBe(true);
        expect(widget.Summary.AverageScore).toBe(50);
        expect(widget.Summary.HealthyCount).toBe(1);
        expect(widget.Summary.AtRiskCount).toBe(2);
        expect(widget.Summary.CriticalCount).toBe(1);
        expect(widget.Summary.StaleCount).toBe(1);
        expect(widget.Summary.StatusTone).toBe('error');

        widget.OnOpenBand(widget.Summary.Bands[0]!);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_SCORES,
            primaryKey: [{ fieldName: 'ID', value: 's-1' }],
            openMode: 'default',
        } satisfies SonarWidgetOpenRecordRequest);

        widget.ModelID = MODEL_ID_1;
        widget.OnOpenBand(widget.Summary.Bands[0]!);
        expect(onOpenRecord).toHaveBeenLastCalledWith({
            entityName: SONAR_ENTITY_SCORE_MODELS,
            primaryKey: [{ fieldName: 'ID', value: MODEL_ID_1 }],
            openMode: 'default',
        } satisfies SonarWidgetOpenRecordRequest);
    });

    it('aggregates across multiple band sets cleanly and supports showEmptyBands and RLS degradation', async () => {
        const bandsById = new Map([
            [BAND_HEALTHY_ID, { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_1, Label: 'Healthy', Severity: 1 }],
            [BAND_WATCH_ID, { ID: BAND_WATCH_ID, BandSetID: BAND_SET_1, Label: 'Watch', Severity: 2 }],
            [BAND_SET2_LOW_ID, { ID: BAND_SET2_LOW_ID, BandSetID: BAND_SET_2, Label: 'Strong', Severity: 1 }],
            [BAND_SET2_HIGH_ID, { ID: BAND_SET2_HIGH_ID, BandSetID: BAND_SET_2, Label: 'Severe', Severity: 2 }],
        ]);

        const multiSetSummary = ComputePortfolioHealthSummary({
            scores: [
                makeScore({ ID: 'm-1', ScoreModelID: MODEL_ID_1, BandID: BAND_HEALTHY_ID, NormalizedScore: 88 }),
                makeScore({ ID: 'm-2', ScoreModelID: MODEL_ID_2, BandID: BAND_SET2_LOW_ID, NormalizedScore: 82 }),
                makeScore({ ID: 'm-3', ScoreModelID: MODEL_ID_2, BandID: BAND_SET2_HIGH_ID, NormalizedScore: 20 }),
            ],
            bandsById,
        });
        expect(multiSetSummary.Bands.map((b) => b.Bucket)).toEqual(['healthy', 'critical']);
        expect(multiSetSummary.Bands[0]?.Count).toBe(2);
        expect(multiSetSummary.Bands[1]?.Count).toBe(1);

        const emptyBandsSummary = ComputePortfolioHealthSummary({
            scores: [makeScore({ ID: 'e-1', BandID: BAND_HEALTHY_ID, NormalizedScore: 90 })],
            bandsById: new Map([
                [BAND_HEALTHY_ID, { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_1, Label: 'Healthy', Severity: 1 }],
                [BAND_WATCH_ID, { ID: BAND_WATCH_ID, BandSetID: BAND_SET_1, Label: 'Watch', Severity: 2 }],
            ]),
            showEmptyBands: true,
        });
        expect(emptyBandsSummary.Bands.length).toBe(2);
        expect(emptyBandsSummary.Bands[1]?.Count).toBe(0);

        // Invalid UUID guard + RLS CanRead = false
        stubTaxonomy();
        const badWidget = createWidgetInstance(new StubSonarWidgetProvider(async () => []));
        badWidget.ModelID = "bad'; DROP TABLE Score;--";
        await badWidget.loadContent();
        expect(badWidget.ErrorMessage).toContain('Invalid UUID parameter');

        const restrictedScores = new EntityInfo({ ID: 'ent-scores', Name: SONAR_ENTITY_SCORES });
        vi.spyOn(restrictedScores, 'GetUserPermisions').mockReturnValue({
            CanCreate: false,
            CanRead: false,
            CanUpdate: false,
            CanDelete: false,
            RoleName: 'Restricted',
            UserID: 'user-sonar-1',
            EntityID: 'ent-scores',
        });
        const rlsProvider = new StubSonarWidgetProvider(async () => {
            throw new Error('Should not query unreadable Scores entity');
        }, [restrictedScores]);
        const rlsWidget = createWidgetInstance(rlsProvider);
        await rlsWidget.loadContent();
        expect(rlsWidget.ErrorMessage).toBeNull();
        expect(rlsWidget.Summary.TotalScored).toBe(0);
        expect(rlsProvider.RecordedBatches).toHaveLength(0);
    });
});
