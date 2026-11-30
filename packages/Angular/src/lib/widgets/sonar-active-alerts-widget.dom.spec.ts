import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    SonarActiveAlertsWidgetComponent,
    type ScoreBandTransitionRow,
} from './sonar-active-alerts-widget.component';
import { SONAR_ENTITY_SCORE_BAND_TRANSITIONS, SONAR_ENTITY_SCORES } from './sonar-widget-base';
import { StubSonarWidgetProvider, makeOkRunViewResult } from './__tests__/stub-sonar-widget-provider';

const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const BAND_SET_ID = '33333333-3333-4333-8333-333333333333';
const BAND_WATCH_ID = '44444444-4444-4444-8444-444444444402';
const BAND_ATRISK_ID = '44444444-4444-4444-8444-444444444403';
const BAND_CRITICAL_ID = '44444444-4444-4444-8444-444444444404';

let initialized = false;

describe('SonarActiveAlertsWidgetComponent DOM rendering', () => {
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

    it('renders bare/frameless/padding-none mj-surface, stat-tiles, card, badges, and interactive rows across states', async () => {
        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get').mockReturnValue([
            { ID: MODEL_ID, Name: 'Enterprise Health' } as never,
        ]);
        vi.spyOn(SonarEngineBase.Instance, 'ScoreBands', 'get').mockReturnValue([
            { ID: BAND_WATCH_ID, BandSetID: BAND_SET_ID, Label: 'Watch', Severity: 2 } as never,
            { ID: BAND_ATRISK_ID, BandSetID: BAND_SET_ID, Label: 'At Risk', Severity: 3 } as never,
            { ID: BAND_CRITICAL_ID, BandSetID: BAND_SET_ID, Label: 'Critical', Severity: 4 } as never,
        ]);

        const transitions: ScoreBandTransitionRow[] = [
            {
                ID: 'tr-dom-1',
                ScoreModelID: MODEL_ID,
                AnchorRecordID: 'Acme Manufacturing',
                FromBandID: BAND_WATCH_ID,
                ToBandID: BAND_CRITICAL_ID,
                Direction: 'Worsening',
                OccurredAt: new Date(Date.now() - 8 * 60_000).toISOString(),
                Handled: false,
                ScoreModel: 'Enterprise Health',
            },
            {
                ID: 'tr-dom-2',
                ScoreModelID: MODEL_ID,
                AnchorRecordID: 'Northwind Logistics',
                FromBandID: BAND_WATCH_ID,
                ToBandID: BAND_ATRISK_ID,
                Direction: 'Worsening',
                OccurredAt: new Date(Date.now() - 45 * 60_000).toISOString(),
                Handled: false,
                ScoreModel: 'Enterprise Health',
            },
        ];

        const provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map((params) => {
                if (params.EntityName === SONAR_ENTITY_SCORE_BAND_TRANSITIONS) {
                    return makeOkRunViewResult<Record<string, unknown>>(transitions);
                }
                if (params.EntityName === SONAR_ENTITY_SCORES) {
                    return makeOkRunViewResult<Record<string, unknown>>([
                        {
                            ID: 'score-dom-1',
                            ScoreModelID: MODEL_ID,
                            AnchorEntityID: '',
                            AnchorRecordID: 'Acme Manufacturing',
                            NormalizedScore: 22,
                            Delta: -19,
                        },
                    ]);
                }
                return makeOkRunViewResult<Record<string, unknown>>([]);
            }),
        );

        const mirror = reflectComponentType(SonarActiveAlertsWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-active-alerts-widget');

        await TestBed.configureTestingModule({
            imports: [SonarActiveAlertsWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(SonarActiveAlertsWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();
        component.Provider = provider;
        component.WidgetHostProps = {
            componentRole: 'widget',
            surface: 'dashboard',
            placementId: 'dom-placement-1',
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

        expect(component.Summary.HasLoadedOnce).toBe(true);
        expect(component.ErrorMessage).toBeNull();
        expect(component.IsLoading).toBe(false);
        expect(component.Summary.TotalCount).toBe(2);

        const hostEl = fixture.nativeElement as HTMLElement;
        const surfaceEl = hostEl.querySelector('mj-surface');
        expect(surfaceEl).not.toBeNull();
        expect(surfaceEl?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surfaceEl?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(surfaceEl?.getAttribute('Padding')).toBe('none');
        expect(hostEl.firstElementChild?.tagName.toLowerCase()).toBe('mj-surface');

        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(3);
        expect(hostEl.querySelectorAll('mj-card').length).toBe(1);

        const rows = hostEl.querySelectorAll('mj-row[data-alert-id]');
        expect(rows.length).toBe(2);
        expect(hostEl.textContent).toContain('Acme Manufacturing');
        expect(hostEl.textContent).toContain('Watch -> Critical');

        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledTimes(1);

        // Compact desktop-widget mode drops 3rd stat-tile
        component.surface = 'desktop-widget';
        component.sizeClass = 'sm';
        fixture.detectChanges();
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(2);

        // Empty state render
        component.Provider = new StubSonarWidgetProvider(async (paramsList) =>
            paramsList.map(() => makeOkRunViewResult<Record<string, unknown>>([])),
        );
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('All clear');

        // Error state render
        component.Provider = new StubSonarWidgetProvider(async () => {
            throw new Error('Query failed in DOM check');
        });
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Query failed in DOM check');
        expect(hostEl.querySelector('button.sonar-widget-btn')?.textContent?.trim()).toBe('Retry');
    });
});
