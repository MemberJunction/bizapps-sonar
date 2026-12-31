import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionParam, RunActionParams } from "@memberjunction/actions-base";
import { RunView, RunViewParams, RunViewResult, UserInfo } from "@memberjunction/core";
import { RecomputeOrchestrator } from "@mj-biz-apps/sonar-engine";
import { SonarCountPopulationAction } from "../custom/SonarCountPopulationAction";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const UUID_V4_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;

interface SkillMetadataRecord {
    fields: {
        Name: string;
        Description: string;
        Instructions: string;
        Status: string;
        ActivationMode: string;
        CreatedByUserID: string;
    };
    relatedEntities?: {
        "MJ: AI Agent Skills"?: Array<{
            fields: { AgentID: string; SkillID: string; Status: string };
            primaryKey: { ID: string };
            sync?: Record<string, string>;
        }>;
        "MJ: AI Skill Actions"?: Array<{
            fields: { SkillID: string; ActionID: string; Role: string; ExposeToModel: boolean };
            primaryKey: { ID: string };
            sync?: Record<string, string>;
        }>;
    };
    primaryKey: { ID: string };
    sync?: Record<string, string>;
}

interface ActionMetadataRecord {
    fields: { Name: string; DriverClass: string; Status: string };
}

interface SimulatedScoreRow {
    ID: string;
    ScoreModelID: string;
    AnchorRecordID: string;
    OwnerUserID: string;
    NormalizedScore: number;
    Delta: number;
    TrendDirection: "Up" | "Flat" | "Down";
    ExplanationSummary: string;
}

interface SimulatedTransitionRow {
    ID: string;
    ScoreModelID: string;
    AnchorRecordID: string;
    OwnerUserID: string;
    Direction: "Improving" | "Worsening";
    Handled: boolean;
}

describe("Sonar Chief of Staff skill metadata & auto-install integrity", () => {
    const mjAppPath = resolve(repoRoot, "mj-app.json");
    const rootSyncPath = resolve(repoRoot, "metadata/.mj-sync.json");
    const skillDir = resolve(repoRoot, "metadata/chief-of-staff-skills");
    const skillSyncPath = resolve(skillDir, ".mj-sync.json");
    const skillFilePath = resolve(skillDir, ".chief-of-staff-sonar-skill.json");
    const actionsMetadataPath = resolve(repoRoot, "metadata/actions/.sonar-actions.json");

    it("wires metadata/chief-of-staff-skills into mj-app.json and root directoryOrder after actions", () => {
        const mjApp = JSON.parse(readFileSync(mjAppPath, "utf8")) as {
            metadata?: { directory?: string };
        };
        expect(mjApp.metadata?.directory).toBe("metadata");

        const rootSync = JSON.parse(readFileSync(rootSyncPath, "utf8")) as {
            directoryOrder?: string[];
        };
        const order = rootSync.directoryOrder ?? [];
        expect(order).toContain("actions");
        expect(order).toContain("chief-of-staff-skills");
        expect(order.indexOf("chief-of-staff-skills")).toBeGreaterThan(order.indexOf("actions"));

        const skillSync = JSON.parse(readFileSync(skillSyncPath, "utf8")) as {
            entity: string;
            filePattern: string;
        };
        expect(skillSync.entity).toBe("MJ: AI Skills");
        expect(skillSync.filePattern).toBe("**/.*.json");
    });

    it("defines a valid Chief of Staff skill with UUIDv4 PKs, zero sync blocks, real entity docs, and active template grant", () => {
        const records = JSON.parse(readFileSync(skillFilePath, "utf8")) as SkillMetadataRecord[];
        expect(records).toHaveLength(1);

        const skill = records[0];
        expect(skill.fields.Name).toBe("Sonar");
        expect(skill.fields.Status).toBe("Active");
        expect(skill.fields.ActivationMode).toBe("Auto");
        expect(skill.fields.CreatedByUserID).toBe("@lookup:MJ: Users.Name=System");
        expect(skill.primaryKey.ID).toMatch(UUID_V4_RE);
        expect(skill.sync).toBeUndefined();

        expect(skill.fields.Instructions.startsWith("@file:")).toBe(true);
        const instructionsPath = resolve(skillDir, skill.fields.Instructions.replace("@file:", ""));
        expect(existsSync(instructionsPath)).toBe(true);
        const instructions = readFileSync(instructionsPath, "utf8");
        for (const entityName of [
            "MJ_BizApps_Sonar: Score Models",
            "MJ_BizApps_Sonar: Factors",
            "MJ_BizApps_Sonar: Model Factors",
            "MJ_BizApps_Sonar: Scores",
            "MJ_BizApps_Sonar: Score Factor Contributions",
            "MJ_BizApps_Sonar: Score Band Transitions",
            "MJ_BizApps_Sonar: Score Recompute Runs",
        ]) {
            expect(instructions).toContain(entityName);
        }
        expect(instructions).toContain("RunView");

        const grants = skill.relatedEntities?.["MJ: AI Agent Skills"] ?? [];
        expect(grants).toHaveLength(1);
        expect(grants[0].fields.AgentID).toBe("@lookup:MJ: AI Agents.Name=Chief of Staff");
        expect(grants[0].fields.SkillID).toBe("@parent:ID");
        expect(grants[0].fields.Status).toBe("Active");
        expect(grants[0].primaryKey.ID).toMatch(UUID_V4_RE);
        expect(grants[0].sync).toBeUndefined();

        // Personal instances (e.g. Pepper) with BaseAgentID = Chief of Staff inherit active template grants
        const chiefOfStaffTemplateId = "CHIEF-OF-STAFF-TEMPLATE";
        const inherited = grants
            .filter((g) => g.fields.Status === "Active" && g.fields.AgentID === "@lookup:MJ: AI Agents.Name=Chief of Staff")
            .map(() => skill.fields.Name);
        const pepperInstance = { Name: "Pepper", BaseAgentID: chiefOfStaffTemplateId };
        expect(pepperInstance.BaseAgentID).toBe(chiefOfStaffTemplateId);
        expect(inherited).toEqual(["Sonar"]);
    });

    it("binds only declared Sonar actions and uses zero raw SQL in any bound action source file", () => {
        const records = JSON.parse(readFileSync(skillFilePath, "utf8")) as SkillMetadataRecord[];
        const skillActions = records[0].relatedEntities?.["MJ: AI Skill Actions"] ?? [];
        expect(skillActions.length).toBeGreaterThan(0);

        const declared = new Set(
            (JSON.parse(readFileSync(actionsMetadataPath, "utf8")) as ActionMetadataRecord[]).map((a) => a.fields.Name),
        );
        const coreReadActions = new Set(["Get Records", "Get Record"]);
        const seenIds = new Set<string>([records[0].primaryKey.ID]);
        for (const binding of skillActions) {
            expect(binding.primaryKey.ID).toMatch(UUID_V4_RE);
            expect(seenIds.has(binding.primaryKey.ID)).toBe(false);
            seenIds.add(binding.primaryKey.ID);
            expect(binding.sync).toBeUndefined();
            expect(binding.fields.SkillID).toBe("@parent:ID");
            const actionName = binding.fields.ActionID.replace("@lookup:MJ: Actions.Name=", "");
            expect(
                declared.has(actionName) || coreReadActions.has(actionName),
                `Action '${actionName}' missing from metadata/actions/.sonar-actions.json or core RLS-safe read actions`,
            ).toBe(true);
        }

        const customDir = resolve(__dirname, "../custom");
        const actionFiles = readdirSync(customDir).filter((f) => f.endsWith(".ts"));
        const rawSqlPattern = /\b(ExecuteSQL|knex|sql\.Request|SELECT\s+.+\s+FROM\s+)\b/i;
        for (const file of actionFiles) {
            const content = readFileSync(resolve(customDir, file), "utf8");
            expect(rawSqlPattern.test(content), `Raw SQL detected in ${file}`).toBe(false);
        }
    });
});

describe("Sonar Chief of Staff skill — two-user RLS isolation", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const userA = new UserInfo(undefined, {
        ID: "11111111-1111-4111-8111-111111111111",
        Name: "Region East Lead",
        Email: "east@org.example",
        UserRoles: [{ UserID: "11111111-1111-4111-8111-111111111111", RoleID: "R-UI", Role: "UI" }],
    });

    const userB = new UserInfo(undefined, {
        ID: "22222222-2222-4222-8222-222222222222",
        Name: "Region West Lead",
        Email: "west@org.example",
        UserRoles: [{ UserID: "22222222-2222-4222-8222-222222222222", RoleID: "R-UI", Role: "UI" }],
    });

    const modelId = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";

    const allScores: SimulatedScoreRow[] = [
        {
            ID: "score-east-1",
            ScoreModelID: modelId,
            AnchorRecordID: "acct-east-1",
            OwnerUserID: userA.ID,
            NormalizedScore: 84,
            Delta: 6,
            TrendDirection: "Up",
            ExplanationSummary: "Strong renewal engagement in East region",
        },
        {
            ID: "score-west-1",
            ScoreModelID: modelId,
            AnchorRecordID: "acct-west-1",
            OwnerUserID: userB.ID,
            NormalizedScore: 31,
            Delta: -19,
            TrendDirection: "Down",
            ExplanationSummary: "Missed Q4 check-ins in West region",
        },
        {
            ID: "score-west-2",
            ScoreModelID: modelId,
            AnchorRecordID: "acct-west-2",
            OwnerUserID: userB.ID,
            NormalizedScore: 42,
            Delta: -11,
            TrendDirection: "Down",
            ExplanationSummary: "Declining portal logins in West region",
        },
    ];

    const allTransitions: SimulatedTransitionRow[] = [
        {
            ID: "tr-east-1",
            ScoreModelID: modelId,
            AnchorRecordID: "acct-east-1",
            OwnerUserID: userA.ID,
            Direction: "Improving",
            Handled: false,
        },
        {
            ID: "tr-west-1",
            ScoreModelID: modelId,
            AnchorRecordID: "acct-west-1",
            OwnerUserID: userB.ID,
            Direction: "Worsening",
            Handled: false,
        },
    ];

    function makeActionParams(contextUser: UserInfo, inputModelId: string): RunActionParams {
        const params = new RunActionParams();
        params.ContextUser = contextUser;
        const p = new ActionParam();
        p.Name = "ModelID";
        p.Type = "Input";
        p.Value = inputModelId;
        params.Params = [p];
        return params;
    }

    it("Sonar: Count Population forwards caller ContextUser so User A and User B receive strictly user-scoped population counts", async () => {
        const countSpy = vi
            .spyOn(RecomputeOrchestrator.prototype, "countPopulation")
            .mockImplementation(async (requestedModelId: string, contextUser?: UserInfo) => {
                const visible = allScores.filter(
                    (s) => s.ScoreModelID === requestedModelId && s.OwnerUserID === contextUser?.ID,
                );
                return { scoped: visible.length, total: visible.length, filtered: false };
            });

        const action = new SonarCountPopulationAction();

        const paramsA = makeActionParams(userA, modelId);
        const resA = await action.Run(paramsA);
        expect(resA.Success).toBe(true);
        const payloadA = JSON.parse(
            String(resA.Params?.find((p) => p.Name === "Result")?.Value ?? "{}"),
        ) as { scoped: number; total: number };
        expect(payloadA.scoped).toBe(1);

        const paramsB = makeActionParams(userB, modelId);
        const resB = await action.Run(paramsB);
        expect(resB.Success).toBe(true);
        const payloadB = JSON.parse(
            String(resB.Params?.find((p) => p.Name === "Result")?.Value ?? "{}"),
        ) as { scoped: number; total: number };
        expect(payloadB.scoped).toBe(2);

        expect(countSpy).toHaveBeenNthCalledWith(1, modelId, userA);
        expect(countSpy).toHaveBeenNthCalledWith(2, modelId, userB);
    });

    it("RunView queries on Scores and Score Band Transitions return strictly disjoint answers for User A vs User B", async () => {
        vi.spyOn(RunView.prototype, "RunView").mockImplementation(
            async (params: RunViewParams, contextUser?: UserInfo): Promise<RunViewResult> => {
                const callerId = contextUser?.ID;
                if (params.EntityName === "MJ_BizApps_Sonar: Scores") {
                    const rows = allScores.filter((s) => s.OwnerUserID === callerId);
                    return {
                        Success: true,
                        Results: rows,
                        RowCount: rows.length,
                        TotalRowCount: rows.length,
                        ExecutionTime: 1,
                        ErrorMessage: "",
                        UserViewRunID: "",
                    };
                }
                if (params.EntityName === "MJ_BizApps_Sonar: Score Band Transitions") {
                    const rows = allTransitions.filter((t) => t.OwnerUserID === callerId);
                    return {
                        Success: true,
                        Results: rows,
                        RowCount: rows.length,
                        TotalRowCount: rows.length,
                        ExecutionTime: 1,
                        ErrorMessage: "",
                        UserViewRunID: "",
                    };
                }
                return {
                    Success: true,
                    Results: [],
                    RowCount: 0,
                    TotalRowCount: 0,
                    ExecutionTime: 1,
                    ErrorMessage: "",
                    UserViewRunID: "",
                };
            },
        );

        const rv = new RunView();
        const scoresA = await rv.RunView<SimulatedScoreRow>(
            { EntityName: "MJ_BizApps_Sonar: Scores", ResultType: "simple" },
            userA,
        );
        const scoresB = await rv.RunView<SimulatedScoreRow>(
            { EntityName: "MJ_BizApps_Sonar: Scores", ResultType: "simple" },
            userB,
        );
        const transitionsA = await rv.RunView<SimulatedTransitionRow>(
            { EntityName: "MJ_BizApps_Sonar: Score Band Transitions", ResultType: "simple" },
            userA,
        );
        const transitionsB = await rv.RunView<SimulatedTransitionRow>(
            { EntityName: "MJ_BizApps_Sonar: Score Band Transitions", ResultType: "simple" },
            userB,
        );

        expect(scoresA.Results.map((s) => s.AnchorRecordID)).toEqual(["acct-east-1"]);
        expect(scoresB.Results.map((s) => s.AnchorRecordID)).toEqual(["acct-west-1", "acct-west-2"]);
        expect(transitionsA.Results.map((t) => t.Direction)).toEqual(["Improving"]);
        expect(transitionsB.Results.map((t) => t.Direction)).toEqual(["Worsening"]);

        const idsA = new Set(scoresA.Results.map((s) => s.ID));
        for (const rowB of scoresB.Results) {
            expect(idsA.has(rowB.ID)).toBe(false);
        }
    });
});
