import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    SONAR_ENTITY_FACTORS,
    SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS,
    SONAR_ENTITY_SCORE_RECOMPUTE_RUNS,
    SonarSignalHealthWidgetComponent,
    type SignalFactorRow,
} from './sonar-signal-health-widget.component';
import { StubSonarWidgetProvider, makeOkRunViewResult } from './__tests__/stub-sonar-widget-provider';

const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const FACTOR_HEALTHY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const FACTOR_PENDING_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

let initialized = false;

describe('SonarSignalHealthWidgetComponent DOM rendering', () => {
    beforeAll(() => {
        if (!initialized) {
            try {
                TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
            } catch {
                // Already initialized
            }
            initialized = true;
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('renders primitives across healthy, degraded, compact tray, loading, empty, and error states', async () => {
        const healthyFactors: SignalFactorRow[] = [
            {
                ID: FACTOR_HEALTHY_ID,
                Name: 'Product Logins',
                Slug: 'product_logins',
                ScoreModelID: MODEL_ID,
                FactorType: 'Declarative',
                PromotionState: null,
                IsExpensive: false,
                ScoreModel: 'Enterprise Health',
                LastValidatedAt: new Date(Date.now() - 86_400_000).toISOString(),
            },
        ];

        const degradedFactors: SignalFactorRow[] = [
            ...healthyFactors,
            {
                ID: FACTOR_PENDING_ID,
                Name: 'Executive Sentiment',
                Slug: 'exec_sentiment',
                ScoreModelID: MODEL_ID,
                FactorType: 'ActionBacked',
                PromotionState: 'Draft',
                IsExpensive: true,
                ScoreModel: 'Enterprise Health',
                LastValidatedAt: null,
            },
        ];

        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
            { ID: MODEL_ID, Name: 'Enterprise Health' } as never,
        ]);
        const factorsSpy = vi
            .spyOn(SonarEngineBase.Instance, 'Factors', 'get')
            .mockReturnValue(healthyFactors as never);

        const mirror = reflectComponentType(SonarSignalHealthWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-signal-health-widget');

        await TestBed.configureTestingModule({
            imports: [SonarSignalHealthWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(SonarSignalHealthWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();

        const okProvider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                if (params.EntityName === SONAR_ENTITY_SCORE_RECOMPUTE_RUNS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        {
                            ID: 'run-dom-1',
                            ScoreModelID: MODEL_ID,
                            Status: 'Succeeded',
                            RecordsScored: 50,
                            DurationMs: 800,
                            ErrorsJSON: null,
                            ScoreModel: 'Enterprise Health',
                            StartedAt: new Date(Date.now() - 120_000).toISOString(),
                        },
                    ]);
                }
                if (params.EntityName === SONAR_ENTITY_SCORE_FACTOR_CONTRIBUTIONS) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        { FactorID: FACTOR_HEALTHY_ID, HadData: true, MissingDataApplied: false },
                    ]);
                }
                return makeOkRunViewResult<Record<string, unknown>>([]);
            }),
        );

        component.Provider = okProvider;
        component.WidgetHostProps = {
            componentRole: 'widget',
            surface: 'dashboard',
            placementId: 'sh-dom-placement-1',
            sizeClass: 'md',
            hostContext: { isCompact: false },
            userSettings: {},
            onOpenRecord,
            onInvokeAction: vi.fn().mockResolvedValue({ success: true }),
            onNotify: vi.fn(),
            onSaveUserSettings: vi.fn(),
        };

        // 1. Healthy state render
        fixture.detectChanges();
        await new Promise((resolve) => setTimeout(resolve, 10));
        await component.loadContent();
        fixture.detectChanges();

        const hostEl = fixture.nativeElement as HTMLElement;
        const surfaceEl = hostEl.querySelector('mj-surface');
        expect(surfaceEl).not.toBeNull();
        expect(surfaceEl?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surfaceEl?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(surfaceEl?.getAttribute('Padding')).toBe('none');
        expect(hostEl.firstElementChild?.tagName.toLowerCase()).toBe('mj-surface');

        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(3);
        expect(hostEl.querySelectorAll('mj-card').length).toBe(1);
        expect(hostEl.querySelectorAll('mj-metric').length).toBeGreaterThanOrEqual(1);
        expect(hostEl.textContent).toContain('All healthy');
        expect(hostEl.textContent).toContain('Product Logins');

        // 2. Degraded state render + interactive row click
        factorsSpy.mockReturnValue(degradedFactors as never);
        await component.loadContent();
        fixture.detectChanges();

        expect(component.Summary.DegradedCount).toBe(1);
        expect(hostEl.textContent).toContain('1 degraded');
        const rows = hostEl.querySelectorAll('mj-row[data-signal-id]');
        expect(rows.length).toBe(2);
        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_FACTORS,
            primaryKey: [{ fieldName: 'ID', value: FACTOR_PENDING_ID }],
            openMode: 'default',
        });

        // 3. Compact tray surface drops 3rd stat-tile
        fixture.componentRef.setInput('surface', 'tray');
        fixture.componentRef.setInput('sizeClass', 'sm');
        fixture.detectChanges();
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(2);

        // 4. Empty state render
        factorsSpy.mockReturnValue([] as never);
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('No scoring signals configured yet.');

        // 5. Loading skeleton state render during first in-flight load
        const loadingFixture = TestBed.createComponent(SonarSignalHealthWidgetComponent);
        const loadingComp = loadingFixture.componentInstance;
        let resolvePending!: (val: ReturnType<typeof makeOkRunViewResult<Record<string, unknown>>>[]) => void;
        loadingComp.Provider = new StubSonarWidgetProvider(
            () =>
                new Promise((res) => {
                    resolvePending = res;
                }),
        );
        factorsSpy.mockReturnValue(healthyFactors as never);
        const pendingLoad = loadingComp.loadContent();
        loadingFixture.detectChanges();
        expect((loadingFixture.nativeElement as HTMLElement).querySelector('.sonar-widget-skeleton-list')).not.toBeNull();
        await vi.waitFor(() => {
            expect(typeof resolvePending).toBe('function');
        });
        resolvePending([makeOkRunViewResult([]), makeOkRunViewResult([])]);
        await pendingLoad;
        loadingFixture.detectChanges();
        expect((loadingFixture.nativeElement as HTMLElement).querySelector('.sonar-widget-skeleton-list')).toBeNull();

        // 6. Error state render
        component.Provider = new StubSonarWidgetProvider(async () => {
            throw new Error('Telemetry connection failed');
        });
        factorsSpy.mockReturnValue(healthyFactors as never);
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Telemetry connection failed');
        expect(hostEl.querySelector('button.sonar-widget-btn')?.textContent?.trim()).toBe('Retry');
    });
});
