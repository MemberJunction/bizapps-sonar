import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseEntity, RunViewParams, UserInfo } from "@memberjunction/core";

const mocks = vi.hoisted(() => ({
    configCalls: [] as Array<{ forceRefresh: boolean; contextUser: UserInfo }>,
    sendCalls: [] as Array<{ params: Record<string, unknown>; contextUser: UserInfo }>,
    sendResult: {
        success: true,
        inAppNotificationId: "notif-1",
        deliveryChannels: { inApp: true, email: true, sms: false },
    },
    sendShouldThrow: false,
    runViewCalls: [] as RunViewParams[],
    openNotificationRows: [] as Array<{
        id: string;
        resourceConfig: unknown;
        setCalls: Array<[string, unknown]>;
        saveResult: boolean;
        savedCount: number;
    }>,
    openNotificationsQuerySuccess: true,
    openNotificationsError: "",
    appAdminRoleRows: [{ RoleID: "role-admin-1" }] as Array<{ RoleID: string }>,
    userRoleRows: [{ UserID: "admin-user-1" }, { UserID: "owner-user-1" }] as Array<{ UserID: string }>,
    scoreBandRows: [] as Array<{ ID: string; Label: string; Severity: number; IsTerminal: boolean }>,
    anchorOwnerRows: [] as Array<Record<string, unknown>>,
    runViewsHandler: null as ((queries: RunViewParams[]) => unknown[]) | null,
    persistedObjects: [] as Array<Record<string, unknown>>,
}));

function makeMockNotificationRow(id: string, resourceConfig: unknown, saveResult = true) {
    const tracker = {
        id,
        resourceConfig,
        setCalls: [] as Array<[string, unknown]>,
        saveResult,
        savedCount: 0,
    };
    mocks.openNotificationRows.push(tracker);
    const entity = {
        Get: (field: string) => {
            if (field === "ID") return id;
            if (field === "ResourceConfiguration") return resourceConfig;
            return null;
        },
        Set: (field: string, value: unknown) => {
            tracker.setCalls.push([field, value]);
        },
        Save: async () => {
            tracker.savedCount++;
            return tracker.saveResult;
        },
        LatestResult: { CompleteMessage: saveResult ? "" : "save failed" },
    } as unknown as BaseEntity;
    return { tracker, entity };
}

const mockEntitiesHolder = vi.hoisted(() => ({
    openNotificationEntities: [] as BaseEntity[],
}));

vi.mock("@memberjunction/notifications", () => ({
    NotificationEngine: {
        Instance: {
            Config: async (forceRefresh: boolean, contextUser: UserInfo) => {
                mocks.configCalls.push({ forceRefresh, contextUser });
            },
            SendNotification: async (params: Record<string, unknown>, contextUser: UserInfo) => {
                mocks.sendCalls.push({ params, contextUser });
                if (mocks.sendShouldThrow) {
                    throw new Error("notification engine unavailable");
                }
                return mocks.sendResult;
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
        RunView: class {
            async RunView(params: RunViewParams) {
                mocks.runViewCalls.push(params);
                if (params.EntityName === "MJ: User Notifications") {
                    if (!mocks.openNotificationsQuerySuccess) {
                        return {
                            Success: false,
                            ErrorMessage: mocks.openNotificationsError || "Invalid column name 'ActionCompletedAt'",
                            Results: [],
                        };
                    }
                    return {
                        Success: true,
                        Results: mockEntitiesHolder.openNotificationEntities,
                    };
                }
                if (params.EntityName === "MJ: Application Roles") {
                    return { Success: true, Results: mocks.appAdminRoleRows };
                }
                if (params.EntityName === "MJ: User Roles") {
                    return { Success: true, Results: mocks.userRoleRows };
                }
                if (params.EntityName === "MJ_BizApps_Sonar: Score Bands") {
                    return { Success: true, Results: mocks.scoreBandRows };
                }
                if (params.EntityName === "Organizations") {
                    return { Success: true, Results: mocks.anchorOwnerRows };
                }
                return { Success: true, Results: [] };
            }
            async RunViews(queries: RunViewParams[]) {
                if (mocks.runViewsHandler) {
                    return mocks.runViewsHandler(queries);
                }
                return queries.map(() => ({ Success: true, Results: [] }));
            }
        },
    };
});

import {
    BandClassificationInput,
    classifyBandTransition,
    deduplicateUserIds,
    isHealthyBand,
    isRiskBand,
    notifyFactorJobFailed,
    notifyRecomputeRunFailed,
    notifyScoreBandTransition,
    SONAR_APPLICATION_ID,
    SONAR_NOTIFICATION_TYPE_IDS,
    SONAR_NOTIFICATION_TYPES,
    stampNotificationsActionCompleted,
    stampRecomputeRunRecovered,
} from "../notifications/SonarNotificationService";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const UUID_V4_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;

const CONTEXT_USER = { ID: "caller-user-1", Name: "Sonar Operator" } as UserInfo;

const STANDARD_BANDS: BandClassificationInput[] = [
    { id: "band-at-risk", label: "At Risk", severity: 3, isTerminal: false },
    { id: "band-neutral", label: "Neutral", severity: 2, isTerminal: false },
    { id: "band-healthy", label: "Healthy", severity: 1, isTerminal: false },
];

function resetMocks(): void {
    mocks.configCalls = [];
    mocks.sendCalls = [];
    mocks.sendResult = {
        success: true,
        inAppNotificationId: "notif-1",
        deliveryChannels: { inApp: true, email: true, sms: false },
    };
    mocks.sendShouldThrow = false;
    mocks.runViewCalls = [];
    mocks.openNotificationRows = [];
    mockEntitiesHolder.openNotificationEntities = [];
    mocks.openNotificationsQuerySuccess = true;
    mocks.openNotificationsError = "";
    mocks.appAdminRoleRows = [{ RoleID: "role-admin-1" }];
    mocks.userRoleRows = [{ UserID: "admin-user-1" }, { UserID: "owner-user-1" }];
    mocks.scoreBandRows = [];
    mocks.anchorOwnerRows = [];
    mocks.runViewsHandler = null;
}

describe("Sonar notification metadata", () => {
    it("ships both Unified Inbox notification types with Edge 10 fields and registers notification-types in directoryOrder", () => {
        const rootSync = JSON.parse(
            readFileSync(resolve(repoRoot, "metadata/.mj-sync.json"), "utf8"),
        ) as { directoryOrder: string[] };
        expect(rootSync.directoryOrder).toContain("notification-types");

        const dirSync = JSON.parse(
            readFileSync(resolve(repoRoot, "metadata/notification-types/.mj-sync.json"), "utf8"),
        ) as { entity: string; filePattern: string };
        expect(dirSync.entity).toBe("MJ: User Notification Types");

        const records = JSON.parse(
            readFileSync(resolve(repoRoot, "metadata/notification-types/.sonar-notification-types.json"), "utf8"),
        ) as Array<{ fields: Record<string, unknown>; primaryKey: { ID: string } }>;
        expect(records).toHaveLength(2);

        const transition = records.find((r) => r.fields.Name === SONAR_NOTIFICATION_TYPES.SCORE_BAND_TRANSITION);
        expect(transition).toBeDefined();
        expect(transition?.primaryKey.ID).toBe(SONAR_NOTIFICATION_TYPE_IDS.SCORE_BAND_TRANSITION);
        expect(transition?.primaryKey.ID).toMatch(UUID_V4_RE);
        expect(transition?.fields).toMatchObject({
            Name: "Sonar: Score Band Transition",
            Priority: 10,
            DefaultPriority: "Normal",
            DefaultNeedsAction: false,
            DefaultInApp: true,
            DefaultEmail: true,
            DefaultSMS: false,
            Icon: "fa-solid fa-satellite-dish",
            Color: "#D97706",
            WrapInBrandKit: true,
        });
        expect(transition?.fields.CardDriverClass).toBeUndefined();

        const failed = records.find((r) => r.fields.Name === SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED);
        expect(failed).toBeDefined();
        expect(failed?.primaryKey.ID).toBe(SONAR_NOTIFICATION_TYPE_IDS.RECOMPUTE_RUN_FAILED);
        expect(failed?.primaryKey.ID).toMatch(UUID_V4_RE);
        expect(failed?.fields).toMatchObject({
            Name: "Sonar: Recompute Run Failed",
            Priority: 5,
            DefaultPriority: "High",
            DefaultNeedsAction: true,
            DefaultInApp: true,
            DefaultEmail: true,
            DefaultSMS: false,
            Icon: "fa-triangle-exclamation",
            Color: "#D32F2F",
            WrapInBrandKit: true,
        });
        expect(failed?.fields.CardDriverClass).toBeUndefined();
    });
});

describe("Score band classification & transition policy", () => {
    it("identifies Risk / At Risk / Churn Risk / Critical / Terminal / high-severity bands as risk", () => {
        expect(isRiskBand({ label: "At Risk", severity: 3 }, STANDARD_BANDS)).toBe(true);
        expect(isRiskBand({ label: "At-Risk", severity: 3 })).toBe(true);
        expect(isRiskBand({ label: "Churn Risk", severity: 2 })).toBe(true);
        expect(isRiskBand({ label: "Risk", severity: 2 })).toBe(true);
        expect(isRiskBand({ label: "Critical", severity: 4 })).toBe(true);
        expect(isRiskBand({ label: "Lapsed", severity: 3, isTerminal: true })).toBe(true);
        expect(isRiskBand({ label: "Tier D", severity: 4, isTerminal: false }, [
            { label: "Tier A", severity: 1 },
            { label: "Tier D", severity: 4 },
        ])).toBe(true);
    });

    it("does NOT misclassify Low Risk / No Risk / Neutral / Watch / Healthy as risk", () => {
        expect(isRiskBand({ label: "Low Risk", severity: 1 })).toBe(false);
        expect(isRiskBand({ label: "No Risk", severity: 0 })).toBe(false);
        expect(isRiskBand({ label: "Neutral", severity: 2 }, STANDARD_BANDS)).toBe(false);
        expect(isRiskBand({ label: "Watch", severity: 2 })).toBe(false);
        expect(isRiskBand({ label: "Healthy", severity: 1 }, STANDARD_BANDS)).toBe(false);
    });

    it("identifies Healthy / Strong / Low Risk / best-severity bands as healthy", () => {
        expect(isHealthyBand({ label: "Healthy", severity: 1 }, STANDARD_BANDS)).toBe(true);
        expect(isHealthyBand({ label: "Strong", severity: 0 })).toBe(true);
        expect(isHealthyBand({ label: "Low Risk", severity: 0 })).toBe(true);
        expect(isHealthyBand({ label: "Neutral", severity: 2 }, STANDARD_BANDS)).toBe(false);
        expect(isHealthyBand({ label: "At Risk", severity: 3 }, STANDARD_BANDS)).toBe(false);
        expect(isHealthyBand({ label: "Tier A", severity: 1 }, [
            { label: "Tier A", severity: 1 },
            { label: "Tier D", severity: 4 },
        ])).toBe(true);
    });

    it("classifies Healthy -> At Risk as High priority + needsAction: true", () => {
        const decision = classifyBandTransition(STANDARD_BANDS[2], STANDARD_BANDS[0], STANDARD_BANDS);
        expect(decision).toEqual({
            shouldNotify: true,
            priority: "High",
            needsAction: true,
            isRiskEntry: true,
            shouldStampRecoveryCompleted: false,
        });
    });

    it("classifies Healthy -> Neutral as Normal priority + needsAction: false without recovery stamp", () => {
        const decision = classifyBandTransition(STANDARD_BANDS[2], STANDARD_BANDS[1], STANDARD_BANDS);
        expect(decision).toEqual({
            shouldNotify: true,
            priority: "Normal",
            needsAction: false,
            isRiskEntry: false,
            shouldStampRecoveryCompleted: false,
        });
    });

    it("classifies At Risk -> Healthy as recovery (stamps ActionCompletedAt) + Normal informational notice", () => {
        const decision = classifyBandTransition(STANDARD_BANDS[0], STANDARD_BANDS[2], STANDARD_BANDS);
        expect(decision).toEqual({
            shouldNotify: true,
            priority: "Normal",
            needsAction: false,
            isRiskEntry: false,
            shouldStampRecoveryCompleted: true,
        });
    });

    it("returns shouldNotify: false for same-band or null target", () => {
        expect(classifyBandTransition(STANDARD_BANDS[0], STANDARD_BANDS[0], STANDARD_BANDS).shouldNotify).toBe(false);
        expect(classifyBandTransition(STANDARD_BANDS[0], null, STANDARD_BANDS).shouldNotify).toBe(false);
    });

    it("deduplicates user IDs case-insensitively while ignoring blanks", () => {
        expect(deduplicateUserIds(["User-A", "user-a", "", null, undefined, "User-B"])).toEqual([
            "User-A",
            "User-B",
        ]);
    });
});

describe("notifyScoreBandTransition & recovery ActionCompletedAt stamping", () => {
    beforeEach(resetMocks);
    afterEach(() => vi.restoreAllMocks());

    it("escalates risk-band entry to High priority + needsAction: true and notifies deduplicated owners/subscribers", async () => {
        const outcome = await notifyScoreBandTransition(
            {
                modelId: "model-1",
                modelName: "2026 Renewal Risk",
                anchorEntityId: "entity-org",
                anchorEntityName: "Organizations",
                anchorRecordId: "org-42",
                anchorDisplayName: "Driftless Valley Creameries",
                transitionId: "trans-1",
                recomputeRunId: "run-1",
                fromBand: STANDARD_BANDS[2],
                toBand: STANDARD_BANDS[0],
                allBands: STANDARD_BANDS,
                direction: "Worsening",
                normalizedScore: 29,
                modelOwnerUserId: "owner-1",
                accountOwnerUserId: "acct-owner-1",
                subscriberUserIds: ["OWNER-1", "sub-1"],
            },
            CONTEXT_USER,
        );

        expect(outcome.decision.priority).toBe("High");
        expect(outcome.decision.needsAction).toBe(true);
        expect(outcome.notificationsStamped).toBe(0);
        expect(outcome.recipientsNotified).toEqual(["acct-owner-1", "owner-1", "sub-1"]);

        expect(mocks.sendCalls).toHaveLength(3);
        const first = mocks.sendCalls[0].params;
        expect(first.typeNameOrId).toBe(SONAR_NOTIFICATION_TYPES.SCORE_BAND_TRANSITION);
        expect(first.priority).toBe("High");
        expect(first.needsAction).toBe(true);
        expect(first.resourceRecordId).toBe("org-42");
        expect(first.resourceEntityName).toBe("Organizations");
        expect(first.sourceApplicationId).toBe(SONAR_APPLICATION_ID);
        expect(String(first.title)).toContain("Driftless Valley Creameries");
        expect(String(first.title)).toContain("At Risk");
    });

    it("sends Normal priority + needsAction: false for non-risk alertable transitions", async () => {
        const outcome = await notifyScoreBandTransition(
            {
                modelId: "model-1",
                modelName: "2026 Renewal Risk",
                anchorEntityName: "Organizations",
                anchorRecordId: "org-42",
                fromBand: STANDARD_BANDS[2],
                toBand: STANDARD_BANDS[1],
                allBands: STANDARD_BANDS,
                direction: "Worsening",
                normalizedScore: 55,
                modelOwnerUserId: "owner-1",
            },
            CONTEXT_USER,
        );

        expect(outcome.decision.priority).toBe("Normal");
        expect(outcome.decision.needsAction).toBe(false);
        expect(outcome.notificationsStamped).toBe(0);
        expect(mocks.sendCalls).toHaveLength(1);
        expect(mocks.sendCalls[0].params.priority).toBe("Normal");
        expect(mocks.sendCalls[0].params.needsAction).toBe(false);
    });

    it("stamps ActionCompletedAt on open risk alerts for the same model when recovering to Healthy (and skips other models)", async () => {
        const sameModel = makeMockNotificationRow(
            "notif-same-model",
            JSON.stringify({ modelId: "model-1", anchorRecordId: "org-42" }),
        );
        const otherModel = makeMockNotificationRow(
            "notif-other-model",
            JSON.stringify({ modelId: "model-999", anchorRecordId: "org-42" }),
        );
        mockEntitiesHolder.openNotificationEntities = [sameModel.entity, otherModel.entity];

        const outcome = await notifyScoreBandTransition(
            {
                modelId: "model-1",
                modelName: "2026 Renewal Risk",
                anchorEntityName: "Organizations",
                anchorRecordId: "org-42",
                fromBand: STANDARD_BANDS[0],
                toBand: STANDARD_BANDS[2],
                allBands: STANDARD_BANDS,
                direction: "Improving",
                normalizedScore: 84,
                modelOwnerUserId: "owner-1",
            },
            CONTEXT_USER,
        );

        expect(outcome.decision.shouldStampRecoveryCompleted).toBe(true);
        expect(outcome.notificationsStamped).toBe(1);

        // Stamped the matching model notification
        expect(sameModel.tracker.savedCount).toBe(1);
        expect(sameModel.tracker.setCalls).toHaveLength(1);
        expect(sameModel.tracker.setCalls[0][0]).toBe("ActionCompletedAt");
        expect(sameModel.tracker.setCalls[0][1]).toBeInstanceOf(Date);

        // Left the other model's open notification untouched
        expect(otherModel.tracker.savedCount).toBe(0);
        expect(otherModel.tracker.setCalls).toHaveLength(0);

        // Verified RunView filter used escaped ResourceRecordID + ActionCompletedAt IS NULL + NotificationTypeID
        const notifQuery = mocks.runViewCalls.find((q) => q.EntityName === "MJ: User Notifications");
        expect(notifQuery?.ResultType).toBe("entity_object");
        expect(notifQuery?.ExtraFilter).toContain("ResourceRecordID='org-42'");
        expect(notifQuery?.ExtraFilter).toContain("ActionCompletedAt IS NULL");
        expect(notifQuery?.ExtraFilter).toContain(
            `NotificationTypeID='${SONAR_NOTIFICATION_TYPE_IDS.SCORE_BAND_TRANSITION}'`,
        );

        // Sent informational Normal recovery notification
        expect(mocks.sendCalls).toHaveLength(1);
        expect(mocks.sendCalls[0].params.priority).toBe("Normal");
        expect(mocks.sendCalls[0].params.needsAction).toBe(false);
    });
});

describe("notifyRecomputeRunFailed, notifyFactorJobFailed & stampRecomputeRunRecovered", () => {
    beforeEach(resetMocks);
    afterEach(() => vi.restoreAllMocks());

    it("notifies deduplicated model owner + Sonar admins with High priority and needsAction: true on recompute failure", async () => {
        const outcome = await notifyRecomputeRunFailed(
            {
                modelId: "model-1",
                modelName: "2026 Renewal Risk",
                recomputeRunId: "run-99",
                errorMessage: "Population query timed out",
                modelOwnerUserId: "owner-user-1",
                triggerType: "Scheduled",
            },
            CONTEXT_USER,
        );

        // owner-user-1 appears in both modelOwnerUserId and admin userRoleRows — deduplicated to 2 recipients.
        expect(outcome.recipientsNotified).toEqual(["owner-user-1", "admin-user-1"]);
        expect(mocks.sendCalls).toHaveLength(2);
        for (const call of mocks.sendCalls) {
            expect(call.params.typeNameOrId).toBe(SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED);
            expect(call.params.priority).toBe("High");
            expect(call.params.needsAction).toBe(true);
            expect(call.params.resourceRecordId).toBe("model-1");
            expect(call.params.resourceEntityName).toBe("MJ_BizApps_Sonar: Score Models");
            expect(call.params.sourceApplicationId).toBe(SONAR_APPLICATION_ID);
            expect(String(call.params.message)).toContain("Population query timed out");
        }
    });

    it("stamps ActionCompletedAt on open recompute failure alerts when a subsequent recompute run succeeds", async () => {
        const openFailure1 = makeMockNotificationRow("fail-notif-1", null);
        const openFailure2 = makeMockNotificationRow("fail-notif-2", null);
        mockEntitiesHolder.openNotificationEntities = [openFailure1.entity, openFailure2.entity];

        const stamped = await stampRecomputeRunRecovered("model-1", CONTEXT_USER);

        expect(stamped).toBe(2);
        expect(openFailure1.tracker.savedCount).toBe(1);
        expect(openFailure2.tracker.savedCount).toBe(1);
        expect(openFailure1.tracker.setCalls[0][0]).toBe("ActionCompletedAt");
        expect(openFailure1.tracker.setCalls[0][1]).toBeInstanceOf(Date);

        const notifQuery = mocks.runViewCalls.find((q) => q.EntityName === "MJ: User Notifications");
        expect(notifQuery?.ExtraFilter).toBe(
            `ResourceRecordID='model-1' AND ActionCompletedAt IS NULL AND NotificationTypeID='${SONAR_NOTIFICATION_TYPE_IDS.RECOMPUTE_RUN_FAILED}'`,
        );
    });

    it("escapes single quotes in ResourceRecordID and fails gracefully on pre-Edge-10 schemas", async () => {
        mocks.openNotificationsQuerySuccess = false;
        mocks.openNotificationsError = "Invalid column name 'ActionCompletedAt'";

        const stamped = await stampNotificationsActionCompleted(
            {
                resourceRecordId: "id-with-'quote'",
                notificationTypeId: SONAR_NOTIFICATION_TYPE_IDS.RECOMPUTE_RUN_FAILED,
            },
            CONTEXT_USER,
        );

        expect(stamped).toBe(0);
        const notifQuery = mocks.runViewCalls.find((q) => q.EntityName === "MJ: User Notifications");
        expect(notifQuery?.ExtraFilter).toContain("ResourceRecordID='id-with-''quote'''");
    });

    it("notifies caller + model owner + Sonar admins on FactorJob failure and swallows NotificationEngine exceptions", async () => {
        const outcome = await notifyFactorJobFailed(
            {
                jobKind: "Commission",
                description: "Cold-chain freight punctuality",
                agentRunId: "agent-run-77",
                errorMessage: "Sandbox syntax error",
            },
            CONTEXT_USER,
        );

        expect(outcome.recipientsNotified).toEqual(["caller-user-1", "admin-user-1", "owner-user-1"]);
        expect(mocks.sendCalls[0].params.typeNameOrId).toBe(SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED);
        expect(mocks.sendCalls[0].params.priority).toBe("High");
        expect(mocks.sendCalls[0].params.needsAction).toBe(true);
        expect(mocks.sendCalls[0].params.resourceRecordId).toBe("agent-run-77");
        expect(mocks.sendCalls[0].params.resourceEntityName).toBe("MJ: AI Agent Runs");

        // Verify graceful failure when NotificationEngine throws
        mocks.sendShouldThrow = true;
        const failedOutcome = await notifyFactorJobFailed(
            {
                jobKind: "Refine",
                description: "Activity Ratio",
                targetActionId: "action-5",
                errorMessage: "LLM timeout",
            },
            CONTEXT_USER,
        );
        expect(failedOutcome.recipientsNotified).toEqual([]);
    });
});
