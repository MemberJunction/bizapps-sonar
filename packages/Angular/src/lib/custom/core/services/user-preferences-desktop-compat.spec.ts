import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Metadata, RunView, type EntityInfo, type RunViewResult } from '@memberjunction/core';
import { UserInfoEngine } from '@memberjunction/core-entities';
import { GraphQLActionClient } from '@memberjunction/graphql-dataprovider';
import { ActionEngineBase } from '@memberjunction/actions-base';
import { NavigationService } from '@memberjunction/ng-shared';
import { SonarEngineBase, type mjBizAppsSonarScoreModelEntity } from '@mj-biz-apps/sonar-entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CurrentModelService } from './current-model.service';
import { FactorService } from './factor.service';
import { ScoreBandService } from './score-band.service';
import { ScoreModelService } from './score-model.service';
import { ScoreReadService } from './score-read.service';
import { SonarDataBusService } from './sonar-data-bus.service';
import { SonarFactorSmithService } from './sonar-factor-smith.service';
import { SonarAssistantConversationService } from '../../features/assistant/sonar-assistant-conversation.service';
import { SonarOverviewResourceComponent } from '../../features/overview/sonar-overview-resource.component';
import { SonarModelSidebarComponent } from '../../shared/model-sidebar/sonar-model-sidebar.component';

const ANGULAR_SRC_DIR = resolve(__dirname, '../../../..');

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: Error) => void;
}

function createDeferred<T>(): Deferred<T> {
    let resolveFn!: (value: T) => void;
    let rejectFn!: (reason?: Error) => void;
    const promise = new Promise<T>((res, rej) => {
        resolveFn = res;
        rejectFn = rej;
    });
    return { promise, resolve: resolveFn, reject: rejectFn };
}

function collectRuntimeTsFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const stat = statSync(full);
        if (stat.isDirectory()) {
            if (entry === '__tests__' || entry === 'generated') continue;
            files.push(...collectRuntimeTsFiles(full));
        } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts') && !entry.endsWith('.test.ts')) {
            files.push(full);
        }
    }
    return files;
}

function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function createColdStartSettings(savedValues: Record<string, string>): {
    gate: Deferred<void>;
    setSpy: ReturnType<typeof vi.spyOn>;
    completeLoad: () => Promise<void>;
} {
    const gate = createDeferred<void>();
    let loaded = false;
    vi.spyOn(UserInfoEngine.Instance, 'Config').mockImplementation(async () => {
        await gate.promise;
        loaded = true;
    });
    vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation((key: string) =>
        loaded ? savedValues[key] : undefined,
    );
    const setSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => undefined);
    const completeLoad = async (): Promise<void> => {
        loaded = true;
        gate.resolve();
        await Promise.resolve();
        await Promise.resolve();
    };
    return { gate, setSpy, completeLoad };
}

describe('Sonar User Preferences & Desktop/Electron Compatibility', () => {
    beforeAll(() => {
        try {
            TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
        } catch {
            // Already initialized by another spec in this worker.
        }
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    describe('CurrentModelService', () => {
        it('hydrates modelId after Config(false) resolves and persists subsequent selections', async () => {
            vi.spyOn(UserInfoEngine.Instance, 'Config').mockResolvedValue(undefined);
            const getSpy = vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue('model-123');
            const setSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => undefined);

            const svc = new CurrentModelService();
            await svc.EnsureLoaded();
            expect(getSpy).toHaveBeenCalledWith('sonar.currentModelId');
            expect(svc.modelId()).toBe('model-123');
            expect(setSpy).not.toHaveBeenCalled();

            svc.select('model-456');
            expect(svc.modelId()).toBe('model-456');
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', 'model-456');

            svc.select(null);
            expect(svc.modelId()).toBeNull();
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', '');
        });

        it('restores saved modelId on cold start once Config(false) resolves without clobbering', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({ 'sonar.currentModelId': 'model-saved' });

            const svc = new CurrentModelService();
            expect(svc.modelId()).toBeNull();
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await svc.EnsureLoaded();

            expect(svc.modelId()).toBe('model-saved');
            expect(setSpy).not.toHaveBeenCalled();
        });

        it('lets local user selection before Config(false) resolves win over stale server value', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({ 'sonar.currentModelId': 'model-stale' });

            const svc = new CurrentModelService();
            svc.select('model-user-pick');
            expect(svc.modelId()).toBe('model-user-pick');
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await svc.EnsureLoaded();

            expect(svc.modelId()).toBe('model-user-pick');
            expect(setSpy).toHaveBeenCalledTimes(1);
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', 'model-user-pick');
        });

        it('treats empty setting or UserInfoEngine errors as null without throwing', async () => {
            vi.spyOn(UserInfoEngine.Instance, 'Config').mockRejectedValue(new Error('not initialized'));
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation(() => {
                throw new Error('not initialized');
            });
            vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => {
                throw new Error('not initialized');
            });

            const svcFallback = new CurrentModelService();
            await svcFallback.EnsureLoaded();
            expect(svcFallback.modelId()).toBeNull();
            expect(() => svcFallback.select('model-789')).not.toThrow();
            expect(svcFallback.modelId()).toBe('model-789');
        });
    });

    describe('SonarModelSidebarComponent cold-start guard', () => {
        function createSidebar(current: CurrentModelService, modelRows: { ID: string; Name: string; Status: string; AnchorEntityID: string }[]): SonarModelSidebarComponent {
            const modelServiceStub = {
                list: vi.fn().mockResolvedValue(modelRows as mjBizAppsSonarScoreModelEntity[]),
            };
            vi.spyOn(SonarEngineBase.Instance, 'GetSignalCountsByModel').mockReturnValue(new Map<string, number>());
            vi.spyOn(Metadata.prototype, 'Entities', 'get').mockReturnValue([] as EntityInfo[]);

            TestBed.configureTestingModule({
                providers: [
                    { provide: ScoreModelService, useValue: modelServiceStub },
                    { provide: CurrentModelService, useValue: current },
                    { provide: SonarDataBusService, useValue: new SonarDataBusService() },
                ],
            });
            return TestBed.runInInjectionContext(() => new SonarModelSidebarComponent());
        }

        it('waits for EnsureLoaded on cold start so saved model is restored instead of overwritten with rows[0]', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({ 'sonar.currentModelId': 'model-second' });
            const current = new CurrentModelService();
            const sidebar = createSidebar(current, [
                { ID: 'model-first', Name: 'First Model', Status: 'Active', AnchorEntityID: 'E1' },
                { ID: 'model-second', Name: 'Second Model', Status: 'Active', AnchorEntityID: 'E1' },
            ]);
            const emitted: string[] = [];
            sidebar.select.subscribe((id: string) => emitted.push(id));

            const refreshPromise = sidebar.refresh();
            await Promise.resolve();
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await refreshPromise;

            expect(current.modelId()).toBe('model-second');
            expect(emitted).toEqual(['model-second']);
            expect(setSpy).not.toHaveBeenCalled();
        });

        it('defaults to rows[0] after Config(false) resolves when no model is saved', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({});
            const current = new CurrentModelService();
            const sidebar = createSidebar(current, [
                { ID: 'model-first', Name: 'First Model', Status: 'Active', AnchorEntityID: 'E1' },
            ]);
            const emitted: string[] = [];
            sidebar.select.subscribe((id: string) => emitted.push(id));

            const refreshPromise = sidebar.refresh();
            await completeLoad();
            await refreshPromise;

            expect(current.modelId()).toBe('model-first');
            expect(emitted).toEqual(['model-first']);
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', 'model-first');
        });
    });

    describe('SonarAssistantConversationService', () => {
        function stubEnvironmentLookup(): void {
            const emptyResult: RunViewResult = {
                Success: true,
                Results: [],
                RowCount: 0,
                TotalRowCount: 0,
                ExecutionTime: 0,
                ErrorMessage: '',
                UserViewRunID: '',
            };
            vi.spyOn(RunView.prototype, 'RunView').mockResolvedValue(emptyResult);
        }

        it('hydrates clamped width and conversationId on cold start once Config(false) resolves', async () => {
            stubEnvironmentLookup();
            const { setSpy, completeLoad } = createColdStartSettings({
                'sonar.assistant.panelWidth': '620',
                'sonar.assistant.conversationId': 'conv-abc',
            });

            const svc = new SonarAssistantConversationService();
            expect(svc.width()).toBe(440);
            expect(svc.chatConversationId()).toBeNull();
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await svc.EnsureLoaded();

            expect(svc.width()).toBe(620);
            expect(svc.chatConversationId()).toBe('conv-abc');
            expect(setSpy).not.toHaveBeenCalled();

            svc.setWidth(9999);
            expect(svc.width()).toBe(760);
            expect(setSpy).toHaveBeenCalledWith('sonar.assistant.panelWidth', '760');

            svc.rememberChatConversation('conv-xyz');
            expect(svc.chatConversationId()).toBe('conv-xyz');
            expect(setSpy).toHaveBeenCalledWith('sonar.assistant.conversationId', 'conv-xyz');
        });

        it('preserves dirty local width while still hydrating clean conversationId on cold start', async () => {
            stubEnvironmentLookup();
            const { setSpy, completeLoad } = createColdStartSettings({
                'sonar.assistant.panelWidth': '620',
                'sonar.assistant.conversationId': 'conv-saved',
            });

            const svc = new SonarAssistantConversationService();
            svc.setWidth(540);
            expect(svc.width()).toBe(540);
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await svc.EnsureLoaded();

            expect(svc.width()).toBe(540);
            expect(svc.chatConversationId()).toBe('conv-saved');
            expect(setSpy).toHaveBeenCalledTimes(1);
            expect(setSpy).toHaveBeenCalledWith('sonar.assistant.panelWidth', '540');
        });

        it('falls back to defaults when settings are missing or invalid', async () => {
            stubEnvironmentLookup();
            vi.spyOn(UserInfoEngine.Instance, 'Config').mockResolvedValue(undefined);
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation((key: string) => {
                if (key === 'sonar.assistant.panelWidth') return 'not-a-number';
                return undefined;
            });

            const svc = new SonarAssistantConversationService();
            await svc.EnsureLoaded();
            expect(svc.width()).toBe(440);
            expect(svc.chatConversationId()).toBeNull();
        });
    });

    describe('SonarOverviewResourceComponent', () => {
        function createOverview(): SonarOverviewResourceComponent {
            TestBed.configureTestingModule({
                providers: [
                    { provide: NavigationService, useValue: {} },
                    { provide: ScoreModelService, useValue: {} },
                    { provide: FactorService, useValue: {} },
                    { provide: ScoreBandService, useValue: {} },
                    { provide: ScoreReadService, useValue: {} },
                    { provide: CurrentModelService, useValue: new CurrentModelService() },
                    { provide: SonarDataBusService, useValue: new SonarDataBusService() },
                ],
            });
            return TestBed.runInInjectionContext(() => new SonarOverviewResourceComponent());
        }

        it('hydrates heroView from UserInfoEngine once Config(false) resolves on cold start', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({ 'sonar.overviewHeroView': 'flow' });

            const cmp = createOverview();
            expect(cmp.heroView()).toBe('insight');
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await cmp.EnsurePreferencesLoaded();

            expect(cmp.heroView()).toBe('flow');
            expect(setSpy).not.toHaveBeenCalled();
        });

        it('lets local setHeroView before Config(false) resolves win over stale server preference', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({ 'sonar.overviewHeroView': 'flow' });

            const cmp = createOverview();
            cmp.setHeroView('mix');
            expect(cmp.heroView()).toBe('mix');
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await cmp.EnsurePreferencesLoaded();

            expect(cmp.heroView()).toBe('mix');
            expect(setSpy).toHaveBeenCalledTimes(1);
            expect(setSpy).toHaveBeenCalledWith('sonar.overviewHeroView', 'mix');
        });
    });

    describe('SonarFactorSmithService', () => {
        it('preserves versions/recordVersion contracts as safe no-ops without browser storage', () => {
            vi.spyOn(UserInfoEngine.Instance, 'Config').mockResolvedValue(undefined);
            const svc = new SonarFactorSmithService();
            expect(svc.versions('action-1')).toEqual([]);
            expect(() => svc.recordVersion('action-1', 'return 1;', 'Initial')).not.toThrow();
            expect(svc.versions('action-1')).toEqual([]);
        });

        it('merges local job labels created during cold start into loaded labels without overwriting saved ones', async () => {
            const { setSpy, completeLoad } = createColdStartSettings({
                'sonar.factorSmith.jobLabels': JSON.stringify({ 'run-old': 'Existing saved label' }),
            });
            vi.spyOn(Metadata, 'Provider', 'get').mockReturnValue({ CurrentUser: { ID: 'user-1' } } as never);
            vi.spyOn(ActionEngineBase.Instance, 'Config').mockResolvedValue(undefined);
            vi.spyOn(ActionEngineBase.Instance, 'Actions', 'get').mockReturnValue([
                { ID: 'act-start', Name: 'Sonar: Start Factor Job' } as never,
            ]);
            vi.spyOn(GraphQLActionClient.prototype, 'RunAction').mockResolvedValue({
                Success: true,
                Message: '',
                Result: [{ Name: 'Result', Value: JSON.stringify({ agentRunId: 'run-new' }) }],
            } as never);

            const svc = new SonarFactorSmithService();
            const started = await svc.startJob('New cold-start signal');
            expect(started).toEqual({ ok: true, agentRunId: 'run-new' });
            // Must NOT overwrite server labels before Config(false) completes.
            expect(setSpy).not.toHaveBeenCalled();

            await completeLoad();
            await svc.EnsureLoaded();

            expect(setSpy).toHaveBeenCalledTimes(1);
            const [, persistedJson] = setSpy.mock.calls[0];
            expect(JSON.parse(persistedJson as string)).toEqual({
                'run-old': 'Existing saved label',
                'run-new': 'New cold-start signal',
            });
        });

        it('awaits Config(false) and resolves saved job labels when loading job status', async () => {
            const { completeLoad } = createColdStartSettings({
                'sonar.factorSmith.jobLabels': JSON.stringify({ 'run-1': 'Track member event attendance' }),
            });
            vi.spyOn(RunView.prototype, 'RunViews')
                .mockResolvedValueOnce([
                    {
                        Success: true,
                        Results: [{ ID: 'run-1', Status: 'Running', __mj_CreatedAt: '2026-12-21T00:00:00Z' }],
                        RowCount: 1,
                        TotalRowCount: 1,
                        ExecutionTime: 0,
                        ErrorMessage: '',
                        UserViewRunID: '',
                    },
                    {
                        Success: true,
                        Results: [],
                        RowCount: 0,
                        TotalRowCount: 0,
                        ExecutionTime: 0,
                        ErrorMessage: '',
                        UserViewRunID: '',
                    },
                ])
                .mockResolvedValueOnce([
                    {
                        Success: true,
                        Results: [{ StepName: 'Synthesize' }],
                        RowCount: 1,
                        TotalRowCount: 1,
                        ExecutionTime: 0,
                        ErrorMessage: '',
                        UserViewRunID: '',
                    },
                ]);

            const svc = new SonarFactorSmithService();
            const statusPromise = svc.loadJobStatus();
            await completeLoad();
            const status = await statusPromise;

            expect(status.inFlight).toHaveLength(1);
            expect(status.inFlight[0].label).toBe('Track member event attendance');
            expect(status.inFlight[0].latestStep).toBe('Synthesize');
        });
    });

    describe('Desktop/Electron zero browser-storage guard', () => {
        it('has zero runtime localStorage or sessionStorage references across sonar-ng', () => {
            const runtimeFiles = collectRuntimeTsFiles(ANGULAR_SRC_DIR);
            expect(runtimeFiles.length).toBeGreaterThan(0);
            const offenders: string[] = [];
            for (const file of runtimeFiles) {
                const code = stripComments(readFileSync(file, 'utf8'));
                if (/\blocalStorage\b|\bsessionStorage\b/.test(code)) {
                    offenders.push(file);
                }
            }
            expect(offenders).toEqual([]);
        });
    });
});
