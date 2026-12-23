import { Metadata, RunView, type EntityInfo, type RunViewParams, type RunViewResult } from '@memberjunction/core';
import { SonarEngineBase, type mjBizAppsSonarScoreBandEntity, type mjBizAppsSonarScoreModelEntity } from '@mj-biz-apps/sonar-entities';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScoreReadService } from './score-read.service';

const PEOPLE_ENTITY_ID = 'E0000000-0000-4000-8000-000000000001';
const RECORD_ID = 'R0000000-0000-4000-8000-000000000001';
const BAND_ID = 'B0000000-0000-4000-8000-000000000001';

const MODELS: Record<string, { Name: string; Status: mjBizAppsSonarScoreModelEntity['Status'] }> = {
    'M-ACTIVE-Z': { Name: 'Zeta Engagement', Status: 'Active' },
    'M-PAUSED-A': { Name: 'Alpha Renewal', Status: 'Paused' },
    'M-DRAFT': { Name: 'Draft Model', Status: 'Draft' },
    'M-ARCHIVED': { Name: 'Old Model', Status: 'Archived' },
};

function scoreRow(id: string, modelId: string, score: number): Record<string, unknown> {
    return {
        ID: id,
        AnchorEntityID: PEOPLE_ENTITY_ID,
        AnchorRecordID: RECORD_ID,
        BandID: BAND_ID,
        NormalizedScore: score,
        ComputedAt: '2026-12-20T03:00:00Z',
        Delta: null,
        TrendDirection: null,
        ScoreModelVersionID: null,
        ScoreModelID: modelId,
    };
}

function ok(results: Record<string, unknown>[]): RunViewResult {
    return { Success: true, Results: results, RowCount: results.length, TotalRowCount: results.length, ExecutionTime: 0, ErrorMessage: '', UserViewRunID: '' };
}

/** Stub the engine cache, the anchor entity's metadata and both RunView entry points. */
function stubReads(rows: Record<string, unknown>[]): { runView: ReturnType<typeof vi.fn> } {
    vi.spyOn(SonarEngineBase.Instance, 'Config').mockResolvedValue(undefined);
    vi.spyOn(SonarEngineBase.Instance, 'GetModelById').mockImplementation(
        (id: string) => (MODELS[id] ? ({ ID: id, ...MODELS[id] } as unknown as mjBizAppsSonarScoreModelEntity) : undefined),
    );
    vi.spyOn(SonarEngineBase.Instance, 'GetBandMapForBandIds').mockReturnValue(
        new Map([[BAND_ID, { ID: BAND_ID, Label: 'Engaged', BandSetID: 'S', Sequence: 1 } as unknown as mjBizAppsSonarScoreBandEntity]]),
    );
    vi.spyOn(Metadata.prototype, 'Entities', 'get').mockReturnValue([]  as EntityInfo[]);
    const runView = vi.fn(async (_params: RunViewParams) => ok(rows));
    vi.spyOn(RunView.prototype, 'RunView').mockImplementation(runView as never);
    vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValue([]);
    return { runView };
}

describe('ScoreReadService.scoresForRecord', () => {
    afterEach(() => vi.restoreAllMocks());

    it('reads every score for the anchor record, filtered by entity and record ID', async () => {
        const { runView } = stubReads([scoreRow('S1', 'M-ACTIVE-Z', 61)]);
        await new ScoreReadService().scoresForRecord(PEOPLE_ENTITY_ID, RECORD_ID);
        const params = runView.mock.calls[0][0] as RunViewParams;
        expect(params.EntityName).toBe('MJ_BizApps_Sonar: Scores');
        expect(params.ExtraFilter).toBe(`AnchorEntityID='${PEOPLE_ENTITY_ID}' AND AnchorRecordID='${RECORD_ID}'`);
        expect(params.Fields).toContain('ScoreModelID');
        expect(params.ResultType).toBe('simple');
    });

    it('keeps Active and Paused models only, sorted by model name, with model and band resolved', async () => {
        stubReads([
            scoreRow('S1', 'M-ACTIVE-Z', 61.4),
            scoreRow('S2', 'M-DRAFT', 10),
            scoreRow('S3', 'M-PAUSED-A', 48.6),
            scoreRow('S4', 'M-ARCHIVED', 90),
        ]);
        const scores = await new ScoreReadService().scoresForRecord(PEOPLE_ENTITY_ID, RECORD_ID);
        expect(scores.map((s) => [s.scoreId, s.modelId, s.modelName, s.normalizedScore, s.bandLabel])).toEqual([
            ['S3', 'M-PAUSED-A', 'Alpha Renewal', 49, 'Engaged'],
            ['S1', 'M-ACTIVE-Z', 'Zeta Engagement', 61, 'Engaged'],
        ]);
    });

    it('returns nothing when the record has no live scores or the read fails', async () => {
        stubReads([scoreRow('S2', 'M-DRAFT', 10)]);
        expect(await new ScoreReadService().scoresForRecord(PEOPLE_ENTITY_ID, RECORD_ID)).toEqual([]);

        vi.restoreAllMocks();
        stubReads([]);
        vi.spyOn(RunView.prototype, 'RunView').mockResolvedValue({ ...ok([]), Success: false, ErrorMessage: 'boom' });
        expect(await new ScoreReadService().scoresForRecord(PEOPLE_ENTITY_ID, RECORD_ID)).toEqual([]);
    });

    it("escapes quotes in the record ID so it can't break out of the filter", async () => {
        const { runView } = stubReads([]);
        await new ScoreReadService().scoresForRecord(PEOPLE_ENTITY_ID, "x' OR 1=1 --");
        expect((runView.mock.calls[0][0] as RunViewParams).ExtraFilter).toContain("AnchorRecordID='x'' OR 1=1 --'");
    });
});
