import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    SonarActiveModelsWidgetComponent,
    type ActiveModelRow,
} from './sonar-active-models-widget.component';
import { SONAR_ENTITY_SCORE_MODELS } from './sonar-widget-base';
import {
    StubSonarWidgetProvider,
    makeOkRunViewResult,
    type StubRunViewRow,
} from './__tests__/stub-sonar-widget-provider';

const MODEL_ID_1 = '11111111-1111-4111-8111-111111111101';
const MODEL_ID_2 = '11111111-1111-4111-8111-111111111102';

let initialized = false;

describe('SonarActiveModelsWidgetComponent DOM rendering', () => {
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

    it('renders primitives across healthy, compact tray, empty, and error states', async () => {
        const models: ActiveModelRow[] = [
            {
                ID: MODEL_ID_1,
                Name: 'Account Health',
                Slug: 'account-health',
                Status: 'Active',
                AnchorEntity: 'Accounts',
                CombineStrategy: 'WeightedSum',
                RecomputeMode: 'Scheduled',
            },
            {
                ID: MODEL_ID_2,
                Name: 'Partner Pulse',
                Slug: 'partner-pulse',
                Status: 'Draft',
                AnchorEntity: 'Partners',
                CombineStrategy: 'WeightedAvg',
                RecomputeMode: 'OnDemand',
            },
        ];

        vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
        const modelsSpy = vi
            .spyOn(SonarEngineBase.Instance, 'ScoreModels', 'get')
            .mockReturnValue(models as never);
        vi.spyOn(SonarEngineBase.Instance, 'ModelFactors', 'get').mockReturnValue([
            { ScoreModelID: MODEL_ID_1 } as never,
            { ScoreModelID: MODEL_ID_1 } as never,
        ]);

        const mirror = reflectComponentType(SonarActiveModelsWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-active-models-widget');

        await TestBed.configureTestingModule({
            imports: [SonarActiveModelsWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(SonarActiveModelsWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();

        component.Provider = new StubSonarWidgetProvider(async () => [
            makeOkRunViewResult<StubRunViewRow>([
                {
                    ID: 'run-dom-1',
                    ScoreModelID: MODEL_ID_1,
                    Status: 'Succeeded',
                    RecordsScored: 42,
                    BandTransitions: 1,
                    DurationMs: 500,
                    StartedAt: new Date(Date.now() - 60_000).toISOString(),
                },
            ]),
        ]);
        component.WidgetHostProps = {
            componentRole: 'widget',
            surface: 'dashboard',
            placementId: 'am-dom-1',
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

        const rows = hostEl.querySelectorAll('mj-row[data-model-id]');
        expect(rows.length).toBe(2);
        expect(hostEl.textContent).toContain('Account Health');
        expect(hostEl.textContent).toContain('Partner Pulse');
        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: SONAR_ENTITY_SCORE_MODELS,
            primaryKey: [{ fieldName: 'ID', value: MODEL_ID_1 }],
            openMode: 'default',
        });

        fixture.componentRef.setInput('surface', 'tray');
        fixture.componentRef.setInput('sizeClass', 'sm');
        fixture.detectChanges();
        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(2);

        modelsSpy.mockReturnValue([] as never);
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('No scoring models match the current filter.');

        vi.spyOn(SonarEngineBase.Instance, 'Config').mockRejectedValue(new Error('Models load failed'));
        await component.loadContent();
        fixture.detectChanges();
        expect(hostEl.textContent).toContain('Models load failed');
        expect(hostEl.querySelector('button.sonar-widget-btn')?.textContent?.trim()).toBe('Retry');
    });
});
