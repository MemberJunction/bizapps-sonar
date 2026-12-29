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
    ComputeActiveModelsSummary,
    DEFAULT_ACTIVE_MODELS_MAX_ITEMS,
    LoadSonarActiveModelsWidget,
    LoadSonarClient,
    MAX_ACTIVE_MODELS_CAP,
    SONAR_ACTIVE_MODELS_WIDGET_CLASS,
    SONAR_ACTIVE_MODELS_WIDGET_METADATA,
    SONAR_ENTITY_SCORE_MODELS,
    SONAR_ENTITY_SCORE_RECOMPUTE_RUNS,
    SonarActiveModelsWidgetComponent,
    type ActiveModelRow,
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

const MODEL_ID_1 = '11111111-1111-4111-8111-111111111101';
const MODEL_ID_2 = '11111111-1111-4111-8111-111111111102';
const MODEL_ID_3 = '11111111-1111-4111-8111-111111111103';

function makeFakeCdr(): ChangeDetectorRef {
    return {
        markForCheck: vi.fn(),
        detach: vi.fn(),
        detectChanges: vi.fn(),
        checkNoChanges: vi.fn(),
        reattach: vi.fn(),
    };
}

function createWidgetInstance(provider?: IMetadataProvider): SonarActiveModelsWidgetComponent {
    const injector = Injector.create({
        providers: [
            { provide: ChangeDetectorRef, useValue: makeFakeCdr() },
            { provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } },
        ],
    });
    const widget = runInInjectionContext(injector, () => new SonarActiveModelsWidgetComponent());
    if (provider) {
        widget.Provider = provider;
    }
    return widget;
}

function createHostProps(overrides: Partial<SonarWidgetHostProps> = {}): SonarWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'sonar-models-placement-1',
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

function makeModel(overrides: Partial<ActiveModelRow> = {}): ActiveModelRow {
    return {
        ID: MODEL_ID_1,
        Name: 'Account Health',
        Slug: 'account-health',
        Status: 'Active',
        AnchorEntity: 'Accounts',
        CombineStrategy: 'WeightedSum',
        RecomputeMode: 'Scheduled',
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

describe('SonarActiveModelsWidgetComponent', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers under BaseDashboardPart, retains in LoadSonarClient(), and matches .sonar-application.json metadata', () => {
        LoadSonarActiveModelsWidget();
        LoadSonarClient();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            SONAR_ACTIVE_MODELS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SonarActiveModelsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find((w) => w.CompiledWidgetClassName === SONAR_ACTIVE_MODELS_WIDGET_CLASS);
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-sliders');

        const meta = SonarActiveModelsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(SONAR_ACTIVE_MODELS_WIDGET_METADATA);
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
        expect(meta.category).toBe('Models & Governance');
        expect(meta.sourceApp).toBe('Sonar');

        const appMeta = JSON.parse(
            readFileSync(resolve(REPO_ROOT_DIR, 'metadata/applications/.sonar-application.json'), 'utf8'),
        ) as { relatedEntities: { 'MJ: Components': ComponentMetaEntry[] } };
        const comp = appMeta.relatedEntities['MJ: Components'].find(
            (c) => c.fields.Name === SONAR_ACTIVE_MODELS_WIDGET_CLASS,
        );
        expect(comp).toBeDefined();
        expect(comp?.primaryKey.ID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
        expect(comp?.fields.Type).toBe('Widget');
        expect(comp?.fields.Status).toBe('Published');
        expect(comp?.fields.ApprovalStatus).toBe('Approved');
        expect(comp?.fields.ExecutionMode).toBe('Compiled');
        expect(comp?.fields.DriverClass).toBe(SONAR_ACTIVE_MODELS_WIDGET_CLASS);
        expect(comp?.fields.Icon).toBe(meta.icon);
        expect(comp?.fields.SupportedSurfaces).toBe('home,dashboard,mobile,tray');
        expect(comp?.fields.Specification.supportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
    });

    it('loads models + recompute runs, prioritizes failed active models, and routes open intents', async () => {
        const models: ActiveModelRow[] = [
            makeModel({ ID: MODEL_ID_1, Name: 'Healthy Active', Status: 'Active' }),
            makeModel({ ID: MODEL_ID_2, Name: 'Failing Active', Status: 'Active' }),
            makeModel({ ID: MODEL_ID_3, Name: 'Draft Model', Status: 'Draft' }),
        ];

        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue(models as never);
        vi.spyOn(SonarEngineBase.Instance, 'ModelFactors', 'get').mockReturnValue([
            { ScoreModelID: MODEL_ID_1 } as never,
            { ScoreModelID: MODEL_ID_1 } as never,
            { ScoreModelID: MODEL_ID_2 } as never,
        ]);

        const onOpenRecord = vi.fn();
        const provider = new StubSonarWidgetProvider(async (params) => {
            expect(params[0]?.EntityName).toBe(SONAR_ENTITY_SCORE_RECOMPUTE_RUNS);
            expect(params[0]?.ResultType).toBe('simple');
            return [
                makeOkRunViewResult<StubRunViewRow>([
                    {
                        ID: 'run-1',
                        ScoreModelID: MODEL_ID_1,
                        Status: 'Succeeded',
                        RecordsScored: 200,
                        BandTransitions: 4,
                        DurationMs: 1200,
                        StartedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
                    },
                    {
                        ID: 'run-2',
                        ScoreModelID: MODEL_ID_2,
                        Status: 'Failed',
                        RecordsScored: 0,
                        BandTransitions: 0,
                        DurationMs: 400,
                        StartedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
                    },
                ]),
            ];
        });

        const widget = createWidgetInstance(provider);
        widget.WidgetHostProps = createHostProps({ onOpenRecord });
        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.Summary.TotalCount).toBe(3);
        expect(widget.Summary.ActiveCount).toBe(2);
        expect(widget.Summary.NonActiveCount).toBe(1);
        expect(widget.Summary.TotalSignalsWired).toBe(3);
        expect(widget.Summary.FailedRunCount).toBe(1);
        expect(widget.Summary.StatusTone).toBe('error');
        expect(widget.Summary.VisibleModels[0]?.ModelId).toBe(MODEL_ID_2);
        expect(widget.Summary.VisibleModels[0]?.BadgeLabel).toBe('Run Failed');

        widget.OnOpenModel(widget.Summary.VisibleModels[0]!);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_SCORE_MODELS,
            primaryKey: [{ fieldName: 'ID', value: MODEL_ID_2 }],
            openMode: 'default',
        } satisfies SonarWidgetOpenRecordRequest);
    });

    it('supports activeOnly filtering, boundary caps, and RLS degradation', async () => {
        const manyModels = Array.from({ length: 30 }, (_, idx) =>
            makeModel({
                ID: `11111111-1111-4111-8111-${String(idx + 1).padStart(12, '0')}`,
                Name: `Model ${String(idx + 1).padStart(2, '0')}`,
                Status: idx < 20 ? 'Active' : 'Draft',
            }),
        );

        const activeOnly = ComputeActiveModelsSummary({
            models: manyModels,
            activeOnly: true,
            maxItems: 50,
        });
        expect(activeOnly.ActiveCount).toBe(20);
        expect(activeOnly.NonActiveCount).toBe(10);
        expect(activeOnly.VisibleModels.every((m) => m.Status === 'Active')).toBe(true);
        expect(activeOnly.ShowingCount).toBe(20);

        const capped = ComputeActiveModelsSummary({
            models: manyModels,
            maxItems: 100,
        });
        expect(capped.ShowingCount).toBe(MAX_ACTIVE_MODELS_CAP);

        const fallback = ComputeActiveModelsSummary({
            models: manyModels,
            maxItems: 0,
        });
        expect(fallback.ShowingCount).toBe(DEFAULT_ACTIVE_MODELS_MAX_ITEMS);

        // RLS CanRead = false on Score Models degrades cleanly
        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        const restricted = new EntityInfo({ ID: 'ent-models', Name: SONAR_ENTITY_SCORE_MODELS });
        vi.spyOn(restricted, 'GetUserPermisions').mockReturnValue({
            CanCreate: false,
            CanRead: false,
            CanUpdate: false,
            CanDelete: false,
            RoleName: 'Restricted',
            UserID: 'user-sonar-1',
            EntityID: 'ent-models',
        });
        const rlsWidget = createWidgetInstance(
            new StubSonarWidgetProvider(async () => {
                throw new Error('Should not query runs when models unreadable');
            }, [restricted]),
        );
        await rlsWidget.loadContent();
        expect(rlsWidget.ErrorMessage).toBeNull();
        expect(rlsWidget.Summary.TotalCount).toBe(0);
    });
});
