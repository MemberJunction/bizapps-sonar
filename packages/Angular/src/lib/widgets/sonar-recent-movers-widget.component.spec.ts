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
    ComputeRecentMoversSummary,
    DEFAULT_RECENT_MOVERS_MAX_ITEMS,
    LoadSonarClient,
    LoadSonarRecentMoversWidget,
    MAX_RECENT_MOVERS_CAP,
    SONAR_ENTITY_SCORES,
    SONAR_RECENT_MOVERS_WIDGET_CLASS,
    SONAR_RECENT_MOVERS_WIDGET_METADATA,
    SonarRecentMoversWidgetComponent,
    type RecentMoverScoreRow,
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
const BAND_HEALTHY_ID = '44444444-4444-4444-8444-444444444401';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';

function makeFakeCdr(): ChangeDetectorRef {
    return {
        markForCheck: vi.fn(),
        detach: vi.fn(),
        detectChanges: vi.fn(),
        checkNoChanges: vi.fn(),
        reattach: vi.fn(),
    };
}

function createWidgetInstance(provider?: IMetadataProvider): SonarRecentMoversWidgetComponent {
    const injector = Injector.create({
        providers: [
            { provide: ChangeDetectorRef, useValue: makeFakeCdr() },
            { provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } },
        ],
    });
    const widget = runInInjectionContext(injector, () => new SonarRecentMoversWidgetComponent());
    if (provider) {
        widget.Provider = provider;
    }
    return widget;
}

function createHostProps(overrides: Partial<SonarWidgetHostProps> = {}): SonarWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'sonar-movers-placement-1',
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

function makeMover(overrides: Partial<RecentMoverScoreRow> = {}): RecentMoverScoreRow {
    return {
        ID: 'score-m-1',
        ScoreModelID: MODEL_ID_1,
        AnchorEntityID: '',
        AnchorRecordID: 'acct-1',
        NormalizedScore: 34,
        PreviousNormalizedScore: 56,
        Delta: -22,
        BandID: BAND_CRITICAL_ID,
        ComputedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
        ScoreModel: 'Account Health',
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
            supportedSurfaces: string[];
        };
    };
    primaryKey: { ID: string };
}

describe('SonarRecentMoversWidgetComponent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers under BaseDashboardPart, retains in LoadSonarClient(), and matches .sonar-application.json metadata', () => {
        LoadSonarRecentMoversWidget();
        LoadSonarClient();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            SONAR_RECENT_MOVERS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SonarRecentMoversWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find((w) => w.CompiledWidgetClassName === SONAR_RECENT_MOVERS_WIDGET_CLASS);
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-chart-line');

        const meta = SonarRecentMoversWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(SONAR_RECENT_MOVERS_WIDGET_METADATA);
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.category).toBe('Engagement & Trends');
        expect(meta.sourceApp).toBe('Sonar');

        const appMeta = JSON.parse(
            readFileSync(resolve(REPO_ROOT_DIR, 'metadata/applications/.sonar-application.json'), 'utf8'),
        ) as { relatedEntities: { 'MJ: Components': ComponentMetaEntry[] } };
        const comp = appMeta.relatedEntities['MJ: Components'].find(
            (c) => c.fields.Name === SONAR_RECENT_MOVERS_WIDGET_CLASS,
        );
        expect(comp).toBeDefined();
        expect(comp?.primaryKey.ID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
        expect(comp?.fields.Type).toBe('Widget');
        expect(comp?.fields.Status).toBe('Published');
        expect(comp?.fields.ApprovalStatus).toBe('Approved');
        expect(comp?.fields.ExecutionMode).toBe('Compiled');
        expect(comp?.fields.DriverClass).toBe(SONAR_RECENT_MOVERS_WIDGET_CLASS);
        expect(comp?.fields.Icon).toBe(meta.icon);
        expect(comp?.fields.SupportedSurfaces).toBe('home,dashboard,desktop-widget');
        expect(comp?.fields.Specification.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
    });

    it('batches fallers and risers via RunViews with ResultType simple and routes open intents', async () => {
        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
            { ID: MODEL_ID_1, Name: 'Account Health' } as never,
        ]);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
            { ID: BAND_HEALTHY_ID, Label: 'Healthy' } as never,
            { ID: BAND_CRITICAL_ID, Label: 'Critical' } as never,
        ]);

        const onOpenRecord = vi.fn();
        const provider = new StubSonarWidgetProvider(async (paramsList) => {
            expect(paramsList.length).toBe(2);
            expect(paramsList[0]?.ResultType).toBe('simple');
            expect(paramsList[0]?.ExtraFilter).toContain('Delta < 0');
            expect(paramsList[1]?.ExtraFilter).toContain('Delta > 0');
            return [
                makeOkRunViewResult<StubRunViewRow>([
                    makeMover({ ID: 'fall-1', AnchorRecordID: 'acct-drop', Delta: -22 }),
                ]),
                makeOkRunViewResult<StubRunViewRow>([
                    makeMover({ ID: 'rise-1', AnchorRecordID: 'acct-gain', Delta: 14, BandID: BAND_HEALTHY_ID, NormalizedScore: 86 }),
                ]),
            ];
        });

        const widget = createWidgetInstance(provider);
        widget.WidgetHostProps = createHostProps({ onOpenRecord });
        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.Summary.TotalCount).toBe(2);
        expect(widget.Summary.FallerCount).toBe(1);
        expect(widget.Summary.RiserCount).toBe(1);
        expect(widget.Summary.NetDelta).toBe(-8);
        expect(widget.Summary.BiggestShiftLabel).toBe('-22');
        expect(widget.Summary.VisibleMovers[0]?.ScoreId).toBe('fall-1');

        widget.OnOpenMover(widget.Summary.VisibleMovers[0]!);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_SCORES,
            primaryKey: [{ fieldName: 'ID', value: 'fall-1' }],
            openMode: 'default',
        } satisfies SonarWidgetOpenRecordRequest);
    });

    it('supports direction filter, caps, invalid UUID guard, and RLS degradation', async () => {
        const scores: RecentMoverScoreRow[] = Array.from({ length: 30 }, (_, idx) =>
            makeMover({
                ID: `score-${idx + 1}`,
                AnchorRecordID: `acct-${idx + 1}`,
                Delta: idx % 2 === 0 ? -(idx + 1) : idx + 1,
            }),
        );

        const fallersOnly = ComputeRecentMoversSummary({ scores, direction: 'fallers', maxItems: 50 });
        expect(fallersOnly.RiserCount).toBe(0);
        expect(fallersOnly.FallerCount).toBe(15);
        expect(fallersOnly.VisibleMovers.every((m) => m.Direction === 'faller')).toBe(true);

        const capped = ComputeRecentMoversSummary({ scores, maxItems: 100 });
        expect(capped.ShowingCount).toBe(MAX_RECENT_MOVERS_CAP);

        const fallback = ComputeRecentMoversSummary({ scores, maxItems: -1 });
        expect(fallback.ShowingCount).toBe(DEFAULT_RECENT_MOVERS_MAX_ITEMS);

        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        const badWidget = createWidgetInstance(new StubSonarWidgetProvider(async () => []));
        badWidget.ModelID = "bad'; DELETE FROM Score;--";
        await badWidget.loadContent();
        expect(badWidget.ErrorMessage).toContain('Invalid UUID parameter');

        const restricted = new EntityInfo({ ID: 'ent-scores', Name: SONAR_ENTITY_SCORES });
        vi.spyOn(restricted, 'GetUserPermisions').mockReturnValue({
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
        }, [restricted]);
        const rlsWidget = createWidgetInstance(rlsProvider);
        await rlsWidget.loadContent();
        expect(rlsWidget.ErrorMessage).toBeNull();
        expect(rlsWidget.Summary.TotalCount).toBe(0);
        expect(rlsProvider.RecordedBatches).toHaveLength(0);
    });
});
