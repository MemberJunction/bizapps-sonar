import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SonarRecentMoversWidgetComponent } from './sonar-recent-movers-widget.component';
import { SONAR_ENTITY_SCORES } from './sonar-widget-base';
import {
    StubSonarWidgetProvider,
    makeOkRunViewResult,
    type StubRunViewRow,
} from './__tests__/stub-sonar-widget-provider';

const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';
const BAND_HEALTHY_ID = '44444444-4444-4444-8444-444444444401';

let initialized = false;

describe('SonarRecentMoversWidgetComponent DOM rendering', () => {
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

    it('renders primitives across populated, compact, empty, and error states', async () => {
        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
            { ID: MODEL_ID, Name: 'Account Health' } as never,
        ]);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
            { ID: BAND_CRITICAL_ID, Label: 'Critical' } as never,
            { ID: BAND_HEALTHY_ID, Label: 'Healthy' } as never,
        ]);

        const mirror = reflectComponentType(SonarRecentMoversWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-recent-movers-widget');

        await TestBed.configureTestingModule({
            imports: [SonarRecentMoversWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(SonarRecentMoversWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();

        component.Provider = new StubSonarWidgetProvider(async () => [
            makeOkRunViewResult<StubRunViewRow>([
                {
                    ID: 'score-dom-fall',
                    ScoreModelID: MODEL_ID,
                    AnchorEntityID: '',
                    AnchorRecordID: 'Acme Corp',
                    NormalizedScore: 28,
                    PreviousNormalizedScore: 50,
                    Delta: -22,
                    BandID: BAND_CRITICAL_ID,
                    ComputedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
                    ScoreModel: 'Account Health',
                },
            ]),
            makeOkRunViewResult<StubRunViewRow>([
                {
                    ID: 'score-dom-rise',
                    ScoreModelID: MODEL_ID,
                    AnchorEntityID: '',
                    AnchorRecordID: 'Globex Inc',
                    NormalizedScore: 88,
                    PreviousNormalizedScore: 76,
                    Delta: 12,
                    BandID: BAND_HEALTHY_ID,
                    ComputedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
                    ScoreModel: 'Account Health',
                },
            ]),
        ]);
        component.WidgetHostProps = {
            componentRole: 'widget',
            surface: 'dashboard',
            placementId: 'rm-dom-1',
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
        expect(hostEl.querySelectorAll('mj-metric').length).toBeGreaterThanOrEqual(1);

        const rows = hostEl.querySelectorAll('mj-row[data-score-id]');
        expect(rows.length).toBe(2);
        expect(hostEl.textContent).toContain('Acme Corp');
        expect(hostEl.textContent).toContain('-22');
        expect(hostEl.textContent).toContain('Globex Inc');
        expect(hostEl.textContent).toContain('+12');

        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_SCORES,
            primaryKey: [{ fieldName: 'ID', value: 'score-dom-fall' }],
            openMode: 'default',
        });

        component.surface = 'desktop-widget';
        component.sizeClass = 'sm';
        fixture.detectChanges();
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(2);

        component.Provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map(() => makeOkRunViewResult<StubRunViewRow>([])),
        );
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Scores held steady');

        component.Provider = new StubSonarWidgetProvider(async () => {
            throw new Error('Movers query failed');
        });
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Movers query failed');
        expect(hostEl.querySelector('button.sonar-widget-btn')?.textContent?.trim()).toBe('Retry');
    });
});
