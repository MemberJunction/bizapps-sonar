import '@angular/compiler';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { Metadata, type EntityInfo } from '@memberjunction/core';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ScoreReadService, type RecordScore, type ScoreContribution } from '../../core/services/score-read.service';
import { SonarRecordScoresComponent } from './sonar-record-scores.component';
import { ResolveComponentResourcesFrom } from '../../__tests__/resolve-component-resources';

const here = dirname(fileURLToPath(import.meta.url));

const ENTITY_NAME = 'Some App: Accounts';
const ENTITY_ID = 'E0000000-0000-4000-8000-000000000009';

function recordScore(scoreId: string, modelName: string, score: number): RecordScore {
    return {
        scoreId,
        anchorRecordId: 'R1',
        name: 'Rimefield Farm',
        normalizedScore: score,
        bandLabel: 'Thriving',
        bandKey: 'healthy',
        computedAt: new Date('2026-12-20T03:00:00Z'),
        delta: null,
        trendDirection: null,
        versionNumber: 2,
        modelId: `M-${scoreId}`,
        modelName,
    };
}

const CONTRIBUTION: ScoreContribution = {
    label: 'Member Footprint',
    rawValue: 3,
    normalizedValue: 0.54,
    weightedValue: 0.2,
    percentOfTotal: 0.25,
    hadData: true,
    explanation: null,
};

interface ScoreReadStub {
    scoresForRecord: ReturnType<typeof vi.fn>;
    contributionsForScores: ReturnType<typeof vi.fn>;
}

async function render(stub: ScoreReadStub, recordId: string | null = 'R1') {
    await TestBed.configureTestingModule({
        imports: [SonarRecordScoresComponent],
        providers: [{ provide: ScoreReadService, useValue: stub }],
    }).compileComponents();
    const fixture = TestBed.createComponent(SonarRecordScoresComponent);
    fixture.componentInstance.EntityName = ENTITY_NAME;
    fixture.componentInstance.RecordID = recordId;
    await vi.waitFor(() => expect(fixture.componentInstance.Loading()).toBe(false));
    fixture.detectChanges();
    return fixture;
}

describe('SonarRecordScoresComponent', () => {
    beforeAll(async () => {
        await ResolveComponentResourcesFrom([here, resolve(here, '../../shared/score-breakdown')]);
        try {
            TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
        } catch {
            // Already initialized by another spec in this worker
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    function stubEntity(found: boolean): void {
        vi.spyOn(Metadata.prototype, 'EntityByName').mockReturnValue(
            found ? ({ ID: ENTITY_ID, Name: ENTITY_NAME } as EntityInfo) : undefined,
        );
    }

    it('is a standalone, entity-agnostic component', () => {
        const mirror = reflectComponentType(SonarRecordScoresComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('sonar-record-scores');
        expect(mirror?.inputs.map((i) => i.propName).sort()).toEqual(['EntityName', 'RecordID']);
    });

    it('loads the record\'s scores by entity ID, renders a card per model and opens the first', async () => {
        stubEntity(true);
        const stub: ScoreReadStub = {
            scoresForRecord: vi.fn().mockResolvedValue([recordScore('S1', 'Company Member Health', 63), recordScore('S2', 'Renewal', 40)]),
            contributionsForScores: vi.fn().mockResolvedValue(new Map([['S1', [CONTRIBUTION]]])),
        };
        const fixture = await render(stub);
        expect(stub.scoresForRecord).toHaveBeenLastCalledWith(ENTITY_ID, 'R1');
        expect(stub.contributionsForScores).toHaveBeenLastCalledWith(['S1', 'S2']);

        const el: HTMLElement = fixture.nativeElement;
        const heads = [...el.querySelectorAll('.sonar-record__head')].map((h) =>
            [...h.querySelectorAll('.sonar-record__name, .sonar-chip, .sonar-record__num')].map((part) => part.textContent?.trim()),
        );
        expect(heads).toEqual([
            ['Company Member Health', 'Thriving', '63/100'],
            ['Renewal', 'Thriving', '40/100'],
        ]);
        expect(el.querySelectorAll('sonar-score-breakdown').length).toBe(1);
        expect(el.textContent).toContain('Member Footprint');
        expect(el.textContent).toContain('model v2');
    });

    it('toggles a model\'s breakdown open and closed', async () => {
        stubEntity(true);
        const fixture = await render({
            scoresForRecord: vi.fn().mockResolvedValue([recordScore('S1', 'A', 63), recordScore('S2', 'B', 40)]),
            contributionsForScores: vi.fn().mockResolvedValue(new Map()),
        });
        const component = fixture.componentInstance;
        component.Toggle('S2');
        component.Toggle('S1');
        expect([component.IsExpanded('S1'), component.IsExpanded('S2')]).toEqual([false, true]);
    });

    it('shows the empty state when nothing scores the record, and skips the read without a record ID', async () => {
        stubEntity(true);
        const stub: ScoreReadStub = { scoresForRecord: vi.fn().mockResolvedValue([]), contributionsForScores: vi.fn().mockResolvedValue(new Map()) };
        const fixture = await render(stub);
        expect(fixture.nativeElement.textContent).toContain('No Sonar model scores this record yet.');

        TestBed.resetTestingModule();
        stub.scoresForRecord.mockClear();
        await render(stub, null);
        expect(stub.scoresForRecord).not.toHaveBeenCalled();
    });

    it('skips the read when the entity is unknown, and reports a failed read', async () => {
        stubEntity(false);
        const stub: ScoreReadStub = { scoresForRecord: vi.fn(), contributionsForScores: vi.fn() };
        await render(stub);
        expect(stub.scoresForRecord).not.toHaveBeenCalled();

        TestBed.resetTestingModule();
        stubEntity(true);
        stub.scoresForRecord.mockRejectedValue(new Error('read failed'));
        const fixture = await render(stub);
        expect(fixture.nativeElement.textContent).toContain('read failed');
    });

    it('clears the spinner and a stale error when the record is cleared mid-read', async () => {
        stubEntity(true);
        let resolveRead: (scores: RecordScore[]) => void = () => undefined;
        const stub: ScoreReadStub = {
            scoresForRecord: vi.fn().mockRejectedValueOnce(new Error('first read failed')),
            contributionsForScores: vi.fn().mockResolvedValue(new Map()),
        };
        const fixture = await render(stub);
        const component = fixture.componentInstance;
        expect(component.ErrorMessage()).toBe('first read failed');

        stub.scoresForRecord.mockImplementationOnce(() => new Promise<RecordScore[]>((resolve) => (resolveRead = resolve)));
        component.RecordID = 'R2';
        expect(component.Loading()).toBe(true);
        component.RecordID = null;
        resolveRead([recordScore('S1', 'A', 63)]);
        await fixture.whenStable();
        fixture.detectChanges();

        expect([component.Loading(), component.ErrorMessage(), component.Scores()]).toEqual([false, null, []]);
        expect(fixture.nativeElement.textContent).not.toContain('Loading scores');
    });
});
