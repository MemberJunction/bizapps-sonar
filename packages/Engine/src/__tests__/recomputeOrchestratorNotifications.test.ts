import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseEntity, RunViewParams, UserInfo } from "@memberjunction/core";
import type { ProcessRunResult, RecordRef, RecordSetProcessOptions } from "@memberjunction/record-set-processor-base";
import type { mjBizAppsSonarScoreModelEntity } from "@mj-biz-apps/sonar-entities";
import type { ScoreResult } from "../scoring/ScoringEngine";

const mocks = vi.hoisted(() => ({
    sendCalls: [] as Array<{ params: Record<string, unknown>; contextUser: UserInfo }>,
    stampedRows: [] as Array<{ id: string; setCalls: Array<[string, unknown]>; saved: boolean }>,
    openNotificationEntities: [] as BaseEntity[],
    runViewCalls: [] as RunViewParams[],
    existingScores: [] as Array<Record<string, unknown>>,
    populationRows: [{ ID: "org-1" }] as Array<Record<string, unknown>>,
    populationQueryFails: false,
    cachedModel: null as Record<string, unknown> | null,
    cachedBands: [
        { ID: "band-at-risk", Label: "At Risk", MinScore: 0, MaxScore: 40, Severity: 3, IsTerminal: false },
        { ID: "band-neutral", Label: "Neutral", MinScore: 40, MaxScore: 70, Severity: 2, IsTerminal: false },
        { ID: "band-healthy", Label: "Healthy", MinScore: 70, MaxScore: 100, Severity: 1, IsTerminal: false },
    ],
    anchorRows: [{ ID: "org-1", Name: "Acme Creamery", OwnerUserID: "acct-owner-1" }],
    savedRuns: [] as Array<Record<string, unknown>>,
    savedTransitions: [] as Array<Record<string, unknown>>,
}));

function makeOpenNotif(id: string, resourceConfig: unknown): BaseEntity {
    const tracker = { id, setCalls: [] as Array<[string, unknown]>, saved: false };
    mocks.stampedRows.push(tracker);
    return {
        Get: (f: string) => (f === "ID" ? id : f === "ResourceConfiguration" ? resourceConfig : null),
        Set: (f: string, v: unknown) => {
            tracker.setCalls.push([f, v]);
        },
        Save: async () => {
            tracker.saved = true;
            return true;
        },
    } as unknown as BaseEntity;
}

vi.mock("@memberjunction/notifications", () => ({
    NotificationEngine: {
        Instance: {
            Config: async () => undefined,
            SendNotification: async (params: Record<string, unknown>, contextUser: UserInfo) => {
                mocks.sendCalls.push({ params, contextUser });
                return { success: true, inAppNotificationId: "n-1", deliveryChannels: { inApp: true, email: true, sms: false } };
            },
        },
    },
}));

vi.mock("@memberjunction/core", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@memberjunction/core")>();
    return {
        ...actual,
        LogError: () => undefined,
        LogStatus: () => undefined,
        Metadata: class {
            EntityByID(id: string) {
                if (id === "anchor-entity-1") {
                    return {
                        ID: "anchor-entity-1",
                        Name: "Organizations",
                        PrimaryKeys: [{ Name: "ID" }],
                        NameField: { Name: "Name" },
                        Fields: [
                            { Name: "ID" },
                            { Name: "Name" },
                            { Name: "OwnerUserID", RelatedEntity: "MJ: Users" },
                        ],
                    };
                }
                return null;
            }
            EntityByName() {
                return null;
            }
            async GetEntityObject(entityName: string) {
                if (entityName === "MJ_BizApps_Sonar: Score Recompute Runs") {
                    const run: Record<string, unknown> = {
                        ID: "run-1",
                        TriggerType: "Manual",
                        NewRecord: () => undefined,
                        Save: async () => {
                            mocks.savedRuns.push({ ...run });
                            return true;
                        },
                    };
                    return run;
                }
                if (entityName === "MJ_BizApps_Sonar: Score Band Transitions") {
                    const tr: Record<string, unknown> = {
                        ID: `trans-${mocks.savedTransitions.length + 1}`,
                        NewRecord: () => undefined,
                        Save: async () => {
                            mocks.savedTransitions.push({ ...tr });
                            return true;
                        },
                    };
                    return tr;
                }
                return {
                    ID: "gen-1",
                    IsSaved: false,
                    NewRecord: () => undefined,
                    Save: async () => true,
                    Delete: async () => true,
                };
            }
        },
        RunView: class {
            async RunView(params: RunViewParams) {
                mocks.runViewCalls.push(params);
                if (params.EntityName === "Organizations") {
                    if (mocks.populationQueryFails) {
                        return { Success: false, ErrorMessage: "SQL timeout on Organizations", Results: [] };
                    }
                    return { Success: true, Results: mocks.anchorRows };
                }
                if (params.EntityName === "MJ: User Notifications") {
                    return { Success: true, Results: mocks.openNotificationEntities };
                }
                if (params.EntityName === "MJ: Application Roles") {
                    return { Success: true, Results: [{ RoleID: "admin-role-1" }] };
                }
                if (params.EntityName === "MJ: User Roles") {
                    return { Success: true, Results: [{ UserID: "sonar-admin-1" }] };
                }
                return { Success: true, Results: [] };
            }
            async RunViews(queries: RunViewParams[]) {
                return queries.map((q) => {
                    if (q.EntityName === "MJ_BizApps_Sonar: Scores") {
                        return { Success: true, Results: mocks.existingScores };
                    }
                    return { Success: true, Results: [] };
                });
            }
        },
    };
});

vi.mock("@memberjunction/record-set-processor", () => ({
    FunctionRecordProcessor: class {
        constructor(public readonly fn: (r: RecordRef) => Promise<{ Status: string }>) {}
    },
    GenericProcessRunTracker: class {},
    RecordSetProcessor: {
        Instance: {
            Process: async (options: RecordSetProcessOptions): Promise<ProcessRunResult> => {
                const src = options.Source as unknown as { records: RecordRef[] };
                const proc = options.Processor as unknown as { fn: (r: RecordRef) => Promise<{ Status: string }> };
                for (const r of src.records) {
                    await proc.fn(r);
                }
                return {
                    Status: "Completed",
                    Total: src.records.length,
                    Processed: src.records.length,
                    Success: src.records.length,
                    Error: 0,
                    Skipped: 0,
                    ProcessRunID: "pr-1",
                };
            },
        },
    },
}));

vi.mock("@memberjunction/record-set-processor-base", () => ({
    ArraySource: class {
        constructor(
            public readonly records: RecordRef[],
            public readonly entityID?: string,
        ) {}
    },
}));

vi.mock("@mj-biz-apps/sonar-entities", () => ({
    SonarEngineBase: {
        Instance: {
            Config: vi.fn(async () => undefined),
            GetModelById: vi.fn(() => mocks.cachedModel),
            GetModelFactorsForModel: vi.fn(() => []),
            GetFactorById: vi.fn(() => undefined),
            GetBandsForBandSet: vi.fn(() => mocks.cachedBands),
        },
    },
}));

import { RecomputeOrchestrator } from "../orchestration/RecomputeOrchestrator";
import { ScorePersister } from "../orchestration/ScorePersister";
import {
    SONAR_NOTIFICATION_TYPE_IDS,
    SONAR_NOTIFICATION_TYPES,
} from "../notifications/SonarNotificationService";

const USER = { ID: "operator-1", Name: "Operator" } as UserInfo;

function resetMocks(): void {
    mocks.sendCalls = [];
    mocks.stampedRows = [];
    mocks.openNotificationEntities = [];
    mocks.runViewCalls = [];
    mocks.existingScores = [];
    mocks.populationQueryFails = false;
    mocks.savedRuns = [];
    mocks.savedTransitions = [];
    mocks.cachedModel = {
        ID: "model-1",
        Name: "Creamery Renewal Risk",
        AnchorEntityID: "anchor-entity-1",
        BandSetID: "bandset-1",
        CombineStrategy: "WeightedSum",
        CurrentVersionID: "ver-1",
        ScoreScaleMin: 0,
        ScoreScaleMax: 100,
        OwnerUserID: "model-owner-1",
        TrendWindowDays: null,
        PopulationFilter: null,
    };
}

describe("RecomputeOrchestrator notification hooks (Failure + Success recovery)", () => {
    beforeEach(resetMocks);

    it("notifies model owner and Sonar admin with High/needsAction when recompute fails", async () => {
        mocks.populationQueryFails = true;
        const orchestrator = new RecomputeOrchestrator();

        await expect(
            orchestrator.recompute("model-1", new Date("2026-06-01T00:00:00Z"), USER),
        ).rejects.toThrow(/SQL timeout on Organizations/);

        // Final run status persisted as Failed
        expect(mocks.savedRuns.at(-1)?.Status).toBe("Failed");

        // Sent Sonar: Recompute Run Failed to model owner + Sonar admin
        expect(mocks.sendCalls).toHaveLength(2);
        const recipients = mocks.sendCalls.map((c) => c.params.userId);
        expect(recipients).toEqual(["model-owner-1", "sonar-admin-1"]);
        for (const call of mocks.sendCalls) {
            expect(call.params.typeNameOrId).toBe(SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED);
            expect(call.params.priority).toBe("High");
            expect(call.params.needsAction).toBe(true);
            expect(call.params.resourceRecordId).toBe("model-1");
        }
    });

    it("stamps ActionCompletedAt on open failure notifications when a subsequent recompute succeeds", async () => {
        mocks.openNotificationEntities = [makeOpenNotif("open-fail-1", null)];
        const orchestrator = new RecomputeOrchestrator();

        const res = await orchestrator.recompute("model-1", new Date("2026-06-02T00:00:00Z"), USER);
        expect(res.status).toBe("Succeeded");

        expect(mocks.stampedRows).toHaveLength(1);
        expect(mocks.stampedRows[0].saved).toBe(true);
        expect(mocks.stampedRows[0].setCalls[0][0]).toBe("ActionCompletedAt");
        expect(mocks.stampedRows[0].setCalls[0][1]).toBeInstanceOf(Date);

        const notifQuery = mocks.runViewCalls.find((q) => q.EntityName === "MJ: User Notifications");
        expect(notifQuery?.ExtraFilter).toContain("ResourceRecordID='model-1'");
        expect(notifQuery?.ExtraFilter).toContain("ActionCompletedAt IS NULL");
        expect(notifQuery?.ExtraFilter).toContain(SONAR_NOTIFICATION_TYPE_IDS.RECOMPUTE_RUN_FAILED);
    });
});

describe("ScorePersister band transition notifications & healthy-band recovery stamping", () => {
    beforeEach(resetMocks);

    it("notifies account owner & model owner at High/needsAction when an entity drops into At Risk", async () => {
        mocks.existingScores = [
            {
                ID: "score-1",
                AnchorRecordID: "org-1",
                NormalizedScore: 82,
                BandID: "band-healthy",
                Save: async () => true,
            },
        ];

        const scores = new Map<string, ScoreResult>([
            [
                "org-1",
                {
                    rawScore: 0.25,
                    normalizedScore: 25,
                    bandId: "band-at-risk",
                    bandLabel: "At Risk",
                    contributions: [],
                },
            ],
        ]);

        const persister = new ScorePersister();
        await persister.write(
            mocks.cachedModel as unknown as mjBizAppsSonarScoreModelEntity,
            "ver-1",
            scores,
            new Date("2026-06-01T00:00:00Z"),
            USER,
            "run-1",
        );

        expect(mocks.savedTransitions).toHaveLength(1);
        expect(mocks.sendCalls).toHaveLength(2);
        expect(mocks.sendCalls.map((c) => c.params.userId)).toEqual(["acct-owner-1", "model-owner-1"]);
        expect(mocks.sendCalls[0].params.typeNameOrId).toBe(SONAR_NOTIFICATION_TYPES.SCORE_BAND_TRANSITION);
        expect(mocks.sendCalls[0].params.priority).toBe("High");
        expect(mocks.sendCalls[0].params.needsAction).toBe(true);
        expect(mocks.sendCalls[0].params.resourceRecordId).toBe("org-1");
        expect(String(mocks.sendCalls[0].params.title)).toContain("Acme Creamery");
    });

    it("stamps ActionCompletedAt and sends Normal notice when an entity recovers from At Risk to Healthy", async () => {
        mocks.existingScores = [
            {
                ID: "score-1",
                AnchorRecordID: "org-1",
                NormalizedScore: 25,
                BandID: "band-at-risk",
                Save: async () => true,
            },
        ];
        mocks.openNotificationEntities = [
            makeOpenNotif("open-risk-1", JSON.stringify({ modelId: "model-1", anchorRecordId: "org-1" })),
        ];

        const scores = new Map<string, ScoreResult>([
            [
                "org-1",
                {
                    rawScore: 0.85,
                    normalizedScore: 85,
                    bandId: "band-healthy",
                    bandLabel: "Healthy",
                    contributions: [],
                },
            ],
        ]);

        const persister = new ScorePersister();
        await persister.write(
            mocks.cachedModel as unknown as mjBizAppsSonarScoreModelEntity,
            "ver-1",
            scores,
            new Date("2026-06-02T00:00:00Z"),
            USER,
            "run-2",
        );

        expect(mocks.savedTransitions).toHaveLength(1);
        expect(mocks.stampedRows).toHaveLength(1);
        expect(mocks.stampedRows[0].saved).toBe(true);
        expect(mocks.stampedRows[0].setCalls[0][0]).toBe("ActionCompletedAt");

        expect(mocks.sendCalls).toHaveLength(2);
        expect(mocks.sendCalls[0].params.priority).toBe("Normal");
        expect(mocks.sendCalls[0].params.needsAction).toBe(false);
    });
});
