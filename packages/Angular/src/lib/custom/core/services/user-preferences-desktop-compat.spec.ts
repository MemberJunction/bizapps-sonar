import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RunView, type RunViewResult } from '@memberjunction/core';
import { UserInfoEngine } from '@memberjunction/core-entities';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CurrentModelService } from './current-model.service';
import { SonarFactorSmithService } from './sonar-factor-smith.service';
import { SonarAssistantConversationService } from '../../features/assistant/sonar-assistant-conversation.service';

const ANGULAR_SRC_DIR = resolve(__dirname, '../../../..');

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

describe('Sonar User Preferences & Desktop/Electron Compatibility', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('CurrentModelService', () => {
        it('hydrates modelId from UserInfoEngine and persists selections via SetSettingDebounced', () => {
            const getSpy = vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue('model-123');
            const setSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => undefined);

            const svc = new CurrentModelService();
            expect(getSpy).toHaveBeenCalledWith('sonar.currentModelId');
            expect(svc.modelId()).toBe('model-123');

            svc.select('model-456');
            expect(svc.modelId()).toBe('model-456');
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', 'model-456');

            svc.select(null);
            expect(svc.modelId()).toBeNull();
            expect(setSpy).toHaveBeenCalledWith('sonar.currentModelId', '');
        });

        it('treats empty setting or UserInfoEngine error as null without throwing', () => {
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue('');
            const svcEmpty = new CurrentModelService();
            expect(svcEmpty.modelId()).toBeNull();

            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation(() => {
                throw new Error('not initialized');
            });
            vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => {
                throw new Error('not initialized');
            });

            const svcFallback = new CurrentModelService();
            expect(svcFallback.modelId()).toBeNull();
            expect(() => svcFallback.select('model-789')).not.toThrow();
            expect(svcFallback.modelId()).toBe('model-789');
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

        it('hydrates clamped width and conversationId from UserInfoEngine and persists updates', () => {
            stubEnvironmentLookup();
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation((key: string) => {
                if (key === 'sonar.assistant.panelWidth') return '620';
                if (key === 'sonar.assistant.conversationId') return 'conv-abc';
                return undefined;
            });
            const setSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => undefined);

            const svc = new SonarAssistantConversationService();
            expect(svc.width()).toBe(620);
            expect(svc.chatConversationId()).toBe('conv-abc');

            svc.setWidth(9999);
            expect(svc.width()).toBe(760);
            expect(setSpy).toHaveBeenCalledWith('sonar.assistant.panelWidth', '760');

            svc.rememberChatConversation('conv-xyz');
            expect(svc.chatConversationId()).toBe('conv-xyz');
            expect(setSpy).toHaveBeenCalledWith('sonar.assistant.conversationId', 'conv-xyz');
        });

        it('falls back to defaults when settings are missing or invalid', () => {
            stubEnvironmentLookup();
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation((key: string) => {
                if (key === 'sonar.assistant.panelWidth') return 'not-a-number';
                return undefined;
            });

            const svc = new SonarAssistantConversationService();
            expect(svc.width()).toBe(440);
            expect(svc.chatConversationId()).toBeNull();
        });
    });

    describe('SonarFactorSmithService', () => {
        it('preserves versions/recordVersion contracts as safe no-ops without browser storage', () => {
            const svc = new SonarFactorSmithService();
            expect(svc.versions('action-1')).toEqual([]);
            expect(() => svc.recordVersion('action-1', 'return 1;', 'Initial')).not.toThrow();
            expect(svc.versions('action-1')).toEqual([]);
        });

        it('reads job labels from UserInfoEngine when loading job status', async () => {
            vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockImplementation((key: string) => {
                if (key === 'sonar.factorSmith.jobLabels') {
                    return JSON.stringify({ 'run-1': 'Track member event attendance' });
                }
                return undefined;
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
            const status = await svc.loadJobStatus();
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
