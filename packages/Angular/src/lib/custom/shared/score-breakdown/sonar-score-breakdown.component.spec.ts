import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ScoreContribution } from '../../core/services/score-read.service';
import { SonarScoreBreakdownComponent } from './sonar-score-breakdown.component';
import { ResolveComponentResourcesFrom } from '../../__tests__/resolve-component-resources';

const here = dirname(fileURLToPath(import.meta.url));

function contribution(label: string, percentOfTotal: number, hadData = true, explanation: string | null = null): ScoreContribution {
    return { label, rawValue: 4, normalizedValue: 0.58, weightedValue: 0.1, percentOfTotal, hadData, explanation };
}

async function render(inputs: Partial<Pick<SonarScoreBreakdownComponent, 'Contributions' | 'Score' | 'MissingSignals' | 'Loading'>>) {
    await TestBed.configureTestingModule({ imports: [SonarScoreBreakdownComponent] }).compileComponents();
    const fixture = TestBed.createComponent(SonarScoreBreakdownComponent);
    Object.assign(fixture.componentInstance, inputs);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('SonarScoreBreakdownComponent', () => {
    beforeAll(async () => {
        await ResolveComponentResourcesFrom([here]);
        try {
            TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
        } catch {
            // Already initialized by another spec in this worker
        }
    });

    afterEach(() => TestBed.resetTestingModule());

    it("gives each signal its share of the score as points, so they add up to the score", async () => {
        const el = await render({
            Score: 60,
            Contributions: [contribution('Spend', 0.5, true, 'Paid 4 invoices'), contribution('Events', 0.5), contribution('Committees', 0, false)],
        });
        const points = [...el.querySelectorAll('.sonar-calc__head .sonar-mono')].map((p) => p.textContent?.trim());
        expect(points).toEqual(['30 pts', '30 pts', '0 pts']);
        expect(el.textContent).toContain('· no data');
        expect(el.textContent).toContain('Paid 4 invoices');
        expect(el.textContent).toContain('60 / 100');
    });

    it('warns about rubric signals with no contribution at all', async () => {
        const el = await render({ Score: 10, Contributions: [contribution('Spend', 1)], MissingSignals: ['Surveys'] });
        expect(el.textContent).toContain('No data for Surveys');
    });

    it('shows loading and empty states instead of the breakdown', async () => {
        expect((await render({ Loading: true })).textContent).toContain('Loading breakdown…');
        TestBed.resetTestingModule();
        expect((await render({ Contributions: [] })).textContent).toContain('No contribution breakdown recorded for this score.');
    });
});
