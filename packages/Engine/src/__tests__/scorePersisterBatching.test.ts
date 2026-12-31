import { describe, it, expect, beforeEach, vi } from "vitest";
import type { RunViewParams, UserInfo } from "@memberjunction/core";
import type { RecordProcessorFn } from "@memberjunction/record-set-processor";
import type { ProcessRunResult, RecordRef, RecordSetProcessOptions } from "@memberjunction/record-set-processor-base";
import type { mjBizAppsSonarScoreModelEntity } from "@mj-biz-apps/sonar-entities";

interface RecordedRunViewsCall {
    queries: RunViewParams[];
}

interface RecordedArraySourceCall {
    records: RecordRef[];
    entityID: string | undefined;
}

function defaultProcessResult(): ProcessRunResult {
    return {
        Status: "Completed",
        Total: 1,
        Processed: 1,
        Success: 1,
        Error: 0,
        Skipped: 0,
        ProcessRunID: "pr-1",
    };
}

const mocks = vi.hoisted(() => ({
    runViewCalls: [] as RunViewParams[],
    runViewsCalls: [] as RecordedRunViewsCall[],
    processOptionsCalls: [] as RecordSetProcessOptions[],
    arraySourceCalls: [] as RecordedArraySourceCall[],
    onProcess: null as ((options: RecordSetProcessOptions) => Promise<void>) | null,
    existingScores: [] as Array<{ ID: string; AnchorRecordID: string; Delete: () => Promise<boolean> }>,
    existingContributions: [] as Array<{ ScoreID: string; Delete: () => Promise<boolean> }>,
    baselineRows: [] as Array<{ AnchorRecordID: string; NormalizedScore: number | null; BandID: string | null }>,
    processResult: {
        Status: "Completed",
        Total: 1,
        Processed: 1,
        Success: 1,
        Error: 0,
        Skipped: 0,
        ProcessRunID: "pr-1",
    } as ProcessRunResult,
}));

vi.mock("@memberjunction/core", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@memberjunction/core")>();
    return {
        ...actual,
        LogStatus: () => undefined,
        Metadata: class {
            EntityByName() {
                return { SchemaName: "__mj_BizAppsSonar", BaseTable: "Score" };
            }
        },
        RunView: class {
            async RunView(params: RunViewParams) {
                mocks.runViewCalls.push(params);
                if (params.EntityName === "MJ_BizApps_Sonar: Scores") {
                    return { Success: true, Results: mocks.existingScores };
                }
                return { Success: true, Results: [] };
            }
            async RunViews(queries: RunViewParams[]) {
                mocks.runViewsCalls.push({ queries });
                return queries.map((q) => {
                    if (q.EntityName === "MJ_BizApps_Sonar: Scores") {
                        return { Success: true, Results: mocks.existingScores };
                    }
                    if (q.EntityName === "MJ_BizApps_Sonar: Score Histories") {
                        return { Success: true, Results: mocks.baselineRows };
                    }
                    if (q.EntityName === "MJ_BizApps_Sonar: Score Factor Contributions") {
                        return { Success: true, Results: mocks.existingContributions };
                    }
                    return { Success: true, Results: [] };
                });
            }
        },
    };
});

vi.mock("@memberjunction/record-set-processor", () => ({
    FunctionRecordProcessor: class {
        constructor(public readonly fn: RecordProcessorFn) {}
    },
    GenericProcessRunTracker: class {},
    RecordSetProcessor: {
        Instance: {
            Process: async (options: RecordSetProcessOptions): Promise<ProcessRunResult> => {
                mocks.processOptionsCalls.push(options);
                if (mocks.onProcess) {
                    await mocks.onProcess(options);
                }
                return mocks.processResult;
            },
        },
    },
}));

vi.mock("@memberjunction/record-set-processor-base", () => ({
    ArraySource: class {
        constructor(
            public readonly records: RecordRef[],
            public readonly entityID?: string,
        ) {
            mocks.arraySourceCalls.push({ records, entityID });
        }
    },
}));

import {
    FunctionRecordProcessor,
    GenericProcessRunTracker,
} from "@memberjunction/record-set-processor";
import { ArraySource } from "@memberjunction/record-set-processor-base";
import { ScorePersister } from "../orchestration/ScorePersister";
import type { ScoreResult } from "../scoring/ScoringEngine";

function makeModel(overrides: Partial<mjBizAppsSonarScoreModelEntity> = {}): mjBizAppsSonarScoreModelEntity {
    return {
        ID: "11111111-1111-1111-1111-111111111111",
        AnchorEntityID: "22222222-2222-2222-2222-222222222222",
        TrendWindowDays: null,
        ...overrides,
    } as mjBizAppsSonarScoreModelEntity;
}

const USER = { ID: "user-1", Name: "Tester" } as UserInfo;

function resetMocks(): void {
    mocks.runViewCalls = [];
    mocks.runViewsCalls = [];
    mocks.processOptionsCalls = [];
    mocks.arraySourceCalls = [];
    mocks.onProcess = null;
    mocks.existingScores = [];
    mocks.existingContributions = [];
    mocks.baselineRows = [];
    mocks.processResult = defaultProcessResult();
}

function makeScoreResult(normalizedScore: number): ScoreResult {
    return {
        rawScore: normalizedScore / 100,
        normalizedScore,
        bandId: "b-1",
        bandLabel: "Healthy",
        contributions: [],
    };
}

describe("ScorePersister batched RunViews & RLS-safe two-step contribution loads", () => {
    beforeEach(resetMocks);

    it("batches Scores + simple Score Histories into one RunViews call and loads contributions via chunked ScoreID IN (...) without raw SQL subqueries", async () => {
        // Seed 250 existing scores so contribution loading must chunk into 200 + 50 within one RunViews batch.
        mocks.existingScores = Array.from({ length: 250 }, (_, i) => ({
            ID: `score-${i}`,
            AnchorRecordID: `anchor-${i}`,
            Delete: async () => true,
        }));
        mocks.baselineRows = [{ AnchorRecordID: "anchor-0", NormalizedScore: 60, BandID: "b-1" }];

        const scores = new Map<string, ScoreResult>([
            [
                "anchor-0",
                {
                    rawScore: 0.75,
                    normalizedScore: 75,
                    bandId: "b-1",
                    bandLabel: "Healthy",
                    contributions: [],
                },
            ],
        ]);
        const persister = new ScorePersister();
        await persister.write(
            makeModel({ TrendWindowDays: 30 }),
            "ver-1",
            scores,
            new Date("2026-06-01T00:00:00Z"),
            USER,
        );

        // Call 1: Scores + Score Histories batched in a single RunViews call.
        expect(mocks.runViewsCalls.length).toBe(2);
        const initialBatch = mocks.runViewsCalls[0].queries;
        expect(initialBatch).toHaveLength(2);
        expect(initialBatch[0].EntityName).toBe("MJ_BizApps_Sonar: Scores");
        expect(initialBatch[1].EntityName).toBe("MJ_BizApps_Sonar: Score Histories");
        expect(initialBatch[1].ResultType).toBe("simple");
        expect(initialBatch[1].Fields).toEqual(["AnchorRecordID", "NormalizedScore", "BandID"]);

        // Call 2: Contributions loaded via 2 chunked ScoreID IN (...) queries in one RunViews batch — ZERO raw SQL subqueries.
        const contribBatch = mocks.runViewsCalls[1].queries;
        expect(contribBatch).toHaveLength(2);
        for (const q of contribBatch) {
            expect(q.EntityName).toBe("MJ_BizApps_Sonar: Score Factor Contributions");
            expect(String(q.ExtraFilter)).toMatch(/^ScoreID IN \(/);
            expect(String(q.ExtraFilter)).not.toMatch(/SELECT\s+ID\s+FROM/i);
        }
    });

    it("skips contribution queries entirely when clearing a model with no existing scores", async () => {
        mocks.existingScores = [];
        const persister = new ScorePersister();
        const count = await persister.write(
            makeModel(),
            "ver-1",
            new Map(),
            new Date("2026-06-01T00:00:00Z"),
            USER,
        );
        expect(count).toBe(0);
        expect(mocks.runViewCalls).toHaveLength(1);
        expect(mocks.runViewsCalls).toHaveLength(0);
    });
});

const LEGACY_CAMEL_CASE_RSP_KEYS = [
    "source",
    "processor",
    "tracker",
    "contextUser",
    "entityID",
    "batchSize",
    "maxConcurrency",
    "resume",
    "onAfterBatch",
] as const;

describe("ScorePersister RecordSetProcessOptions contract (MJ next PascalCase)", () => {
    beforeEach(resetMocks);

    it("passes PascalCase RecordSetProcessOptions members and zero legacy camelCase keys to Process()", async () => {
        const model = makeModel();
        const scoreA = makeScoreResult(82);
        const scoreB = makeScoreResult(64);
        const scores = new Map<string, ScoreResult>([
            ["anchor-a", scoreA],
            ["anchor-b", scoreB],
        ]);

        const count = await new ScorePersister().write(model, "ver-1", scores, new Date("2026-06-01T00:00:00Z"), USER, "run-1");

        expect(count).toBe(2);
        expect(mocks.processOptionsCalls).toHaveLength(1);

        const options: RecordSetProcessOptions = mocks.processOptionsCalls[0];
        expect(options.Source).toBeInstanceOf(ArraySource);
        expect(options.Processor).toBeInstanceOf(FunctionRecordProcessor);
        expect(options.Tracker).toBeInstanceOf(GenericProcessRunTracker);
        expect(options.ContextUser).toBe(USER);
        expect(options.EntityID).toBe(model.AnchorEntityID);
        expect(options.BatchSize).toBe(200);
        expect(options.MaxConcurrency).toBe(ScorePersister.DefaultConcurrency);
        expect(options.Resume).toBe(false);
        expect(typeof options.OnAfterBatch).toBe("function");

        const optionKeys = Object.keys(options);
        for (const legacyKey of LEGACY_CAMEL_CASE_RSP_KEYS) {
            expect(optionKeys).not.toContain(legacyKey);
        }

        expect(mocks.arraySourceCalls).toEqual([
            {
                entityID: model.AnchorEntityID,
                records: [
                    { EntityID: model.AnchorEntityID, RecordID: "anchor-a", Record: scoreA },
                    { EntityID: model.AnchorEntityID, RecordID: "anchor-b", Record: scoreB },
                ],
            },
        ]);
    });

    it("wires OnAfterBatch to onProgress during Process() and returns null so RSP continues", async () => {
        const progressEvents: Array<[number, number]> = [];
        let gateDecision: { Continue: boolean; Reason?: string } | null | undefined;
        mocks.onProcess = async (options) => {
            if (options.OnAfterBatch) {
                gateDecision = await options.OnAfterBatch([], 1);
            }
        };

        const scores = new Map<string, ScoreResult>([
            ["anchor-a", makeScoreResult(80)],
            ["anchor-b", makeScoreResult(70)],
        ]);
        await new ScorePersister().write(
            makeModel(),
            "ver-1",
            scores,
            new Date("2026-06-01T00:00:00Z"),
            USER,
            undefined,
            undefined,
            (processed, total) => progressEvents.push([processed, total]),
        );

        expect(gateDecision).toBeNull();
        expect(progressEvents).toEqual([
            [1, 2],
            [2, 2],
        ]);
    });

    it("throws with run diagnostics and skips departure deletes when Process() does not complete", async () => {
        const deleteSpy = vi.fn(async () => true);
        mocks.existingScores = [{ ID: "score-departed", AnchorRecordID: "anchor-departed", Delete: deleteSpy }];
        mocks.processResult = {
            Status: "Failed",
            Total: 1,
            Processed: 1,
            Success: 0,
            Error: 1,
            Skipped: 0,
            ProcessRunID: "pr-failed-42",
            ErrorMessage: "circuit breaker tripped",
        };

        const scores = new Map<string, ScoreResult>([["anchor-a", makeScoreResult(75)]]);
        const persister = new ScorePersister();

        await expect(
            persister.write(makeModel(), "ver-1", scores, new Date("2026-06-01T00:00:00Z"), USER),
        ).rejects.toThrow(/Status=Failed.*ProcessRunID=pr-failed-42.*circuit breaker tripped/);
        expect(deleteSpy).not.toHaveBeenCalled();
    });
});
