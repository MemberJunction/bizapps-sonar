import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionParam, RunActionParams } from "@memberjunction/actions-base";
import { AgentRunner } from "@memberjunction/ai-agents";
import { MJAIAgentEntityExtended } from "@memberjunction/ai-core-plus";
import { Metadata, RunView, RunViewParams, RunViewResult } from "@memberjunction/core";
import { MJActionEntity } from "@memberjunction/core-entities";
import {
    FACTOR_BRIEF_PROMPT_NAME,
    loadActionSmithAndFactorBrief,
    renderFactorBrief,
} from "../custom/actionsmith.shared";
import { SonarAuthorFactorAction } from "../custom/SonarAuthorFactorAction";
import { SonarRefineFactorActionAction } from "../custom/SonarRefineFactorActionAction";
import { SonarStartFactorJobAction } from "../custom/SonarStartFactorJobAction";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const promptDir = resolve(repoRoot, "metadata/prompts");
const promptJsonPath = resolve(promptDir, ".sonar-factor-brief-prompt.json");
const promptSyncPath = resolve(promptDir, ".mj-sync.json");
const templateDir = resolve(repoRoot, "metadata/templates");
const templateJsonPath = resolve(templateDir, ".sonar-templates.json");
const templateSyncPath = resolve(templateDir, ".mj-sync.json");
const UUID_V4_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;

interface PromptMetadataRecord {
    fields: {
        Name: string;
        Description: string;
        TemplateID: string;
        TypeID: string;
        Status: string;
        ResponseFormat: string;
        MinPowerRank: number;
        SelectionStrategy: string;
        AIModelTypeID: string;
        PowerPreference: string;
        PromptRole: string;
        RequireSpecificModels: boolean;
    };
    primaryKey: { ID: string };
    sync?: Record<string, string>;
}

interface TemplateMetadataRecord {
    fields: {
        Name: string;
        IsActive: boolean;
    };
    relatedEntities?: {
        "MJ: Template Contents"?: Array<{
            fields: {
                TemplateID: string;
                TemplateText: string;
            };
            primaryKey: { ID: string };
        }>;
    };
    primaryKey: { ID: string };
}

const TEMPLATE_TEXT = (() => {
    const templates = JSON.parse(readFileSync(templateJsonPath, "utf8")) as TemplateMetadataRecord[];
    const briefTemplate = templates.find((t) => t.fields.Name === FACTOR_BRIEF_PROMPT_NAME);
    const content = briefTemplate?.relatedEntities?.["MJ: Template Contents"]?.[0];
    const fileRef = (content?.fields.TemplateText ?? "").replace("@file:", "");
    return readFileSync(resolve(templateDir, fileRef), "utf8");
})();

const PROMPT_ID = "ED969292-0DD7-4B05-A0D5-5CEF4C622542";
const TEMPLATE_ID = "11111111-2222-4333-8444-555555555555";

function okResult<T>(rows: T[]): RunViewResult<T> {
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

function makeParams(entries: { Name: string; Value: string }[]): RunActionParams {
    const params = new RunActionParams();
    params.Params = entries.map((e) => {
        const p = new ActionParam();
        p.Name = e.Name;
        p.Type = "Input";
        p.Value = e.Value;
        return p;
    });
    return params;
}

function mockAgentAndPromptViews(agent: MJAIAgentEntityExtended | null, templateText: string | null = TEMPLATE_TEXT) {
    const runViewsSpy = vi.spyOn(RunView.prototype, "RunViews").mockImplementation(async (requests: RunViewParams[]) => {
        return requests.map((req) => {
            if (req.EntityName === "MJ: AI Agents") {
                return okResult(agent ? [agent] : []);
            }
            if (req.EntityName === "MJ: AI Prompts") {
                return okResult([{ ID: PROMPT_ID, TemplateID: TEMPLATE_ID }]);
            }
            return okResult([]);
        });
    });
    const runViewSpy = vi.spyOn(RunView.prototype, "RunView").mockImplementation(async (req: RunViewParams) => {
        if (req.EntityName === "MJ: AI Prompts") {
            return okResult([{ ID: PROMPT_ID, TemplateID: TEMPLATE_ID }]);
        }
        if (req.EntityName === "MJ: Template Contents") {
            return okResult(templateText != null ? [{ ID: "tc-1", TemplateText: templateText }] : []);
        }
        return okResult([]);
    });
    return { runViewsSpy, runViewSpy };
}

describe("Sonar Factor Action Brief metadata & single source of truth", () => {
    it("declares a valid MJ: AI Prompts record matching Sonar's model-selection convention", () => {
        const records = JSON.parse(readFileSync(promptJsonPath, "utf8")) as PromptMetadataRecord[];
        expect(records).toHaveLength(1);

        const rec = records[0];
        expect(rec.primaryKey.ID).toMatch(UUID_V4_RE);
        expect(rec.sync).toBeUndefined();
        expect(rec.fields.Name).toBe(FACTOR_BRIEF_PROMPT_NAME);
        expect(rec.fields.TypeID).toBe("@lookup:MJ: AI Prompt Types.Name=Chat");
        expect(rec.fields.Status).toBe("Active");
        expect(rec.fields.SelectionStrategy).toBe("Default");
        expect(rec.fields.MinPowerRank).toBe(15);
        expect(rec.fields.PowerPreference).toBe("Highest");
        expect(rec.fields.AIModelTypeID).toBe("E8A5CCEC-6A37-EF11-86D4-000D3A4E707E");
        expect(rec.fields.RequireSpecificModels).toBe(false);
        expect(rec.fields.PromptRole).toBe("User");
        expect(rec.fields.TemplateID).toMatch(UUID_V4_RE);

        const templates = JSON.parse(readFileSync(templateJsonPath, "utf8")) as TemplateMetadataRecord[];
        const briefTemplate = templates.find((t) => t.primaryKey.ID === rec.fields.TemplateID);
        expect(briefTemplate).toBeDefined();
        expect(briefTemplate?.fields.Name).toBe(FACTOR_BRIEF_PROMPT_NAME);
        const content = briefTemplate?.relatedEntities?.["MJ: Template Contents"]?.[0];
        expect(content?.primaryKey.ID).toMatch(UUID_V4_RE);
        expect(content?.fields.TemplateText).toBe("@file:templates/sonar-factor-brief.template.md");

        const syncCfg = JSON.parse(readFileSync(promptSyncPath, "utf8")) as {
            ignoreDirectories?: string[];
            pull?: { filter?: string };
        };
        expect(syncCfg.pull?.filter).toContain(rec.primaryKey.ID);

        const tplSyncCfg = JSON.parse(readFileSync(templateSyncPath, "utf8")) as {
            ignoreDirectories?: string[];
            pull?: { filter?: string };
        };
        expect(tplSyncCfg.ignoreDirectories).toContain("templates");
        expect(tplSyncCfg.pull?.filter).toContain(rec.fields.TemplateID);
    });

    it("preserves all requirements from both prior FACTOR_BRIEF copies", () => {
        const templateFile = resolve(templateDir, "templates/sonar-factor-brief.template.md");
        expect(existsSync(templateFile)).toBe(true);

        const requiredPhrases = [
            "SONAR FACTOR-ACTION",
            "AnchorRecordID",
            "e.g. a member",
            "AsOf",
            "be time-aware",
            "Value",
            "Explanation",
            "score waterfall and explainability",
            "ANCHOR CONTRACT",
            "NEVER Load a different entity by",
            "DECLARATIVE-FIRST",
            "decay/recency curves",
            "cheaper, no code review needed",
            "FactorActionContract",
            "Type='Runtime'",
            "CodeApprovalStatus='Pending'",
            "Never assume it is approved.",
            "SANDBOX API",
            "utilities.entity.Load",
            "utilities.ai.ExecutePrompt",
            "trim is not a function",
            "SELF-TEST EFFICIENTLY",
            "SINGLE representative record",
            "SAME error recurs twice",
        ];
        for (const phrase of requiredPhrases) {
            expect(TEMPLATE_TEXT, `Missing required phrase: ${phrase}`).toContain(phrase);
        }
    });

    it("removes all hardcoded FACTOR_BRIEF constants from custom actions", () => {
        const customDir = resolve(__dirname, "../custom");
        const files = readdirSync(customDir).filter((f) => f.endsWith(".ts"));
        for (const file of files) {
            const source = readFileSync(resolve(customDir, file), "utf8");
            expect(source, `Hardcoded FACTOR_BRIEF still in ${file}`).not.toMatch(/\bconst\s+FACTOR_BRIEF\b/);
            expect(source, `Hardcoded brief body still in ${file}`).not.toContain("You are authoring a SONAR FACTOR-ACTION");
        }
    });
});

describe("renderFactorBrief & loadActionSmithAndFactorBrief", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("renders the author brief without a Context section when context is omitted", async () => {
        mockAgentAndPromptViews(null);
        const out = await renderFactorBrief({ description: "Compute 90-day streak score." }, undefined);

        expect(out).toContain("SONAR FACTOR-ACTION");
        expect(out).toContain("The signal to build:\nCompute 90-day streak score.");
        expect(out).not.toContain("Context (anchor + available sources):");
        expect(out).not.toContain("Improve the EXISTING signal");
    });

    it("renders the author brief with Context unescaped (autoescape: false)", async () => {
        mockAgentAndPromptViews(null);
        const out = await renderFactorBrief(
            {
                description: "Ratio of Q&A replies < 24h",
                context: "Anchor: Members & Owners -> child field 'PersonID'",
            },
            undefined,
        );

        expect(out).toContain("Ratio of Q&A replies < 24h");
        expect(out).toContain("Context (anchor + available sources):\nAnchor: Members & Owners -> child field 'PersonID'");
        expect(out).not.toContain("&amp;");
        expect(out).not.toContain("&lt;");
        expect(out).not.toContain("&#39;");
    });

    it("renders the refine brief unescaped with a fenced javascript block", async () => {
        mockAgentAndPromptViews(null);
        const code = "if (a < b && c > d) return 'ok';";
        const out = await renderFactorBrief(
            {
                existingSignalName: "Renewal Velocity",
                feedback: "Guard null dates & divide-by-zero",
                currentCode: code,
            },
            undefined,
        );

        expect(out).toContain('Improve the EXISTING signal "Renewal Velocity".');
        expect(out).toContain("Requested change:\nGuard null dates & divide-by-zero");
        expect(out).toContain(`\`\`\`javascript\n${code}\n\`\`\``);
        expect(out).not.toContain("&lt;");
        expect(out).not.toContain("&amp;&amp;");
    });

    it("throws a clear error when the prompt metadata or content row is missing", async () => {
        vi.spyOn(RunView.prototype, "RunView").mockResolvedValueOnce(okResult([]));
        await expect(renderFactorBrief({ description: "x" }, undefined)).rejects.toThrow(
            `AI prompt '${FACTOR_BRIEF_PROMPT_NAME}' not found`,
        );

        vi.spyOn(RunView.prototype, "RunView")
            .mockResolvedValueOnce(okResult([{ ID: PROMPT_ID, TemplateID: null }]));
        await expect(renderFactorBrief({ description: "x" }, undefined)).rejects.toThrow("has no linked template");

        vi.spyOn(RunView.prototype, "RunView")
            .mockResolvedValueOnce(okResult([{ ID: PROMPT_ID, TemplateID: TEMPLATE_ID }]))
            .mockResolvedValueOnce(okResult([]));
        await expect(renderFactorBrief({ description: "x" }, undefined)).rejects.toThrow("has no content row");
    });

    it("batches ActionSmith and prompt lookups into one RunViews call and disables injection", async () => {
        const fakeAgent = { InjectNotes: true, InjectExamples: true } as MJAIAgentEntityExtended;
        const { runViewsSpy, runViewSpy } = mockAgentAndPromptViews(fakeAgent);

        const res = await loadActionSmithAndFactorBrief({ description: "Engagement decay" }, undefined);
        expect(res.agent).toBe(fakeAgent);
        expect(fakeAgent.InjectNotes).toBe(false);
        expect(fakeAgent.InjectExamples).toBe(false);
        expect(res.content).toContain("Engagement decay");
        expect(runViewsSpy).toHaveBeenCalledTimes(1);
        expect(runViewsSpy.mock.calls[0][0].map((r: RunViewParams) => r.EntityName)).toEqual([
            "MJ: AI Agents",
            "MJ: AI Prompts",
        ]);
        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(runViewSpy.mock.calls[0][0].EntityName).toBe("MJ: Template Contents");
    });

    it("skips template content lookup when ActionSmith is not found", async () => {
        const { runViewSpy } = mockAgentAndPromptViews(null);
        const res = await loadActionSmithAndFactorBrief({ description: "x" }, undefined);
        expect(res).toEqual({ agent: null, content: null });
        expect(runViewSpy).not.toHaveBeenCalled();
    });
});

describe("Factor authoring actions delegate prompt rendering to the shared helper", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("SonarAuthorFactorAction passes the rendered brief to ActionSmith", async () => {
        const fakeAgent = { InjectNotes: true, InjectExamples: true } as MJAIAgentEntityExtended;
        mockAgentAndPromptViews(fakeAgent);
        const runAgentSpy = vi.spyOn(AgentRunner.prototype, "RunAgent").mockResolvedValue({
            success: true,
            payload: { actionId: "a-1", approvalStatus: "Pending", name: "Streak Score" },
        } as Awaited<ReturnType<AgentRunner["RunAgent"]>>);

        const result = await new SonarAuthorFactorAction().Run(
            makeParams([
                { Name: "Description", Value: "Score weekly streaks" },
                { Name: "Context", Value: "Anchor: People" },
            ]),
        );

        expect(result.Success).toBe(true);
        expect(runAgentSpy).toHaveBeenCalledTimes(1);
        const msg = runAgentSpy.mock.calls[0][0].conversationMessages[0].content as string;
        expect(msg).toContain("SONAR FACTOR-ACTION");
        expect(msg).toContain("Score weekly streaks");
        expect(msg).toContain("Anchor: People");
    });

    it("SonarStartFactorJobAction passes the rendered brief to detached ActionSmith", async () => {
        const fakeAgent = { InjectNotes: true, InjectExamples: true } as MJAIAgentEntityExtended;
        mockAgentAndPromptViews(fakeAgent);
        const runAgentSpy = vi.spyOn(AgentRunner.prototype, "RunAgent").mockImplementation(async (opts) => {
            opts.onAgentRunCreated?.("run-123");
            return { success: true } as Awaited<ReturnType<AgentRunner["RunAgent"]>>;
        });

        const result = await new SonarStartFactorJobAction().Run(
            makeParams([{ Name: "Description", Value: "Sentiment trend" }]),
        );

        expect(result.Success).toBe(true);
        expect(runAgentSpy).toHaveBeenCalledTimes(1);
        const msg = runAgentSpy.mock.calls[0][0].conversationMessages[0].content as string;
        expect(msg).toContain("SONAR FACTOR-ACTION");
        expect(msg).toContain("Sentiment trend");
    });

    it("SonarRefineFactorActionAction renders the revision brief from the shared prompt", async () => {
        const fakeAgent = { InjectNotes: true, InjectExamples: true } as MJAIAgentEntityExtended;
        mockAgentAndPromptViews(fakeAgent);
        const targetAction = {
            IsSaved: true,
            Name: "Activity Ratio",
            Code: "return { Value: a < b ? 1 : 0, Explanation: 'ok' };",
            Load: vi.fn().mockResolvedValue(true),
        } as unknown as MJActionEntity;
        vi.spyOn(Metadata.prototype, "GetEntityObject").mockResolvedValue(targetAction);
        const runAgentSpy = vi.spyOn(AgentRunner.prototype, "RunAgent").mockImplementation(async (opts) => {
            opts.onAgentRunCreated?.("run-456");
            return { success: true } as Awaited<ReturnType<AgentRunner["RunAgent"]>>;
        });

        const result = await new SonarRefineFactorActionAction().Run(
            makeParams([
                { Name: "TargetActionID", Value: "11111111-1111-4111-8111-111111111111" },
                { Name: "Feedback", Value: "Handle empty inputs" },
            ]),
        );

        expect(result.Success).toBe(true);
        expect(runAgentSpy).toHaveBeenCalledTimes(1);
        const msg = runAgentSpy.mock.calls[0][0].conversationMessages[0].content as string;
        expect(msg).toContain("SONAR FACTOR-ACTION");
        expect(msg).toContain('Improve the EXISTING signal "Activity Ratio".');
        expect(msg).toContain("Handle empty inputs");
        expect(msg).toContain("return { Value: a < b ? 1 : 0, Explanation: 'ok' };");
    });
});
