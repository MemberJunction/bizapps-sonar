import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SonarPortfolioHealthWidgetComponent } from './sonar-portfolio-health-widget.component';
import { SONAR_ENTITY_SCORES } from './sonar-widget-base';
import {
    StubSonarWidgetProvider,
    makeOkRunViewResult,
    type StubRunViewRow,
} from './__tests__/stub-sonar-widget-provider';

const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const BAND_SET_ID = '33333333-3333-4333-8333-333333333333';
const BAND_HEALTHY_ID = '44444444-4444-4444-8444-444444444401';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';

let initialized = false;

describe('SonarPortfolioHealthWidgetComponent DOM rendering', () => {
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

    it('renders bare mj-surface, stat tiles, band bar, rows, compact mode, empty, and error states', async () => {
        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
            { ID: MODEL_ID, Name: 'Account Health', Status: 'Active' } as never,
        ]);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
            { ID: BAND_HEALTHY_ID, BandSetID: BAND_SET_ID, Label: 'Healthy', Severity: 1 } as never,
            { ID: BAND_CRITICAL_ID, BandSetID: BAND_SET_ID, Label: 'Critical', Severity: 4 } as never,
        ]);

        const mirror = reflectComponentType(SonarPortfolioHealthWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-portfolio-health-widget');

        await TestBed.configureTestingModule({
            imports: [SonarPortfolioHealthWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(SonarPortfolioHealthWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();

        component.Provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                if (params.EntityName === SONAR_ENTITY_SCORES) {
                    return makeOkRunViewResult<StubRunViewRow>([
                        { ID: 's-1', ScoreModelID: MODEL_ID, BandID: BAND_HEALTHY_ID, NormalizedScore: 90, TrendDirection: 'Up', IsStale: false },
                        { ID: 's-2', ScoreModelID: MODEL_ID, BandID: BAND_HEALTHY_ID, NormalizedScore: 80, TrendDirection: 'Flat', IsStale: false },
                        { ID: 's-3', ScoreModelID: MODEL_ID, BandID: BAND_CRITICAL_ID, NormalizedScore: 18, TrendDirection: 'Down', IsStale: true },
                    ]);
                }
                return makeOkRunViewResult<StubRunViewRow>([]);
            }),
        );
        component.WidgetHostProps = {
            componentRole: 'widget',
            surface: 'dashboard',
            placementId: 'ph-dom-1',
            sizeClass: 'md',
            hostContext: { isCompact: false },
            userSettings: {},
            onOpenRecord,
            onInvokeAction: vi.fn().mockResolvedValue({ success: true }),
            onNotify: vi.fn(),
            onSaveUserSettings: vi.fn(),
        };

        fixture.detectChanges();
        await new Promise((resolve) => setTimeout(resolve, 10));
        await component.loadContent();
        fixture.detectChanges();

        const hostEl = fixture.nativeElement as HTMLElement;
        const surfaceEl = hostEl.querySelector('mj-surface');
        expect(surfaceEl?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surfaceEl?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(surfaceEl?.getAttribute('Padding')).toBe('none');
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(3);
        expect(hostEl.querySelectorAll('mj-card').length).toBe(1);
        expect(hostEl.querySelectorAll('.sonar-ph-bar-seg').length).toBe(2);

        const rows = hostEl.querySelectorAll('mj-row[data-band-key]');
        expect(rows.length).toBe(2);
        expect(hostEl.textContent).toContain('Healthy');
        expect(hostEl.textContent).toContain('Critical');
        expect(hostEl.textContent).toContain('1 stale');

        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledTimes(1);

        component.surface = 'desktop-widget';
        component.sizeClass = 'sm';
        fixture.detectChanges();
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(2);

        component.Provider = new StubSonarWidgetProvider(async () => [makeOkRunViewResult<StubRunViewRow>([])]);
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('No scored records found yet.');

        component.Provider = new StubSonarWidgetProvider(async () => {
            throw new Error('Portfolio query failed');
        });
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Portfolio query failed');
        expect(hostEl.querySelector('button.sonar-widget-btn')?.textContent?.trim()).toBe('Retry');
    });
});
