import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionParam, RunActionParams } from "@memberjunction/actions-base";
import { AgentRunner } from "@memberjunction/ai-agents";
import { MJAIAgentEntityExtended } from "@memberjunction/ai-core-plus";
import { Metadata, RunView, RunViewParams, RunViewResult, UserInfo } from "@memberjunction/core";
import { MJActionEntity } from "@memberjunction/core-entities";

const notifyFactorJobFailedMock = vi.hoisted(() => vi.fn(async () => ({ recipientsNotified: ["user-1"] })));

vi.mock("@mj-biz-apps/sonar-engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@mj-biz-apps/sonar-engine")>();
    return {
        ...actual,
        notifyFactorJobFailed: notifyFactorJobFailedMock,
    };
});

import { SonarStartFactorJobAction } from "../custom/SonarStartFactorJobAction";
import { SonarRefineFactorActionAction } from "../custom/SonarRefineFactorActionAction";
import { SonarAuthorFactorAction } from "../custom/SonarAuthorFactorAction";
import { cancelRun } from "../custom/actionsmith.shared";

const CONTEXT_USER = { ID: "user-1", Name: "Signal Author" } as UserInfo;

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
    params.ContextUser = CONTEXT_USER;
    params.Params = entries.map((e) => {
        const p = new ActionParam();
        p.Name = e.Name;
        p.Type = "Input";
        p.Value = e.Value;
        return p;
    });
    return params;
}

function mockAgentAndBrief() {
    const fakeAgent = { InjectNotes: true, InjectExamples: true } as MJAIAgentEntityExtended;
    vi.spyOn(RunView.prototype, "RunViews").mockImplementation(async (requests: RunViewParams[]) =>
        requests.map((req) => {
            if (req.EntityName === "MJ: AI Agents") return okResult([fakeAgent]);
            if (req.EntityName === "MJ: AI Prompts") return okResult([{ ID: "p-1", TemplateID: "t-1" }]);
            return okResult([]);
        }),
    );
    vi.spyOn(RunView.prototype, "RunView").mockImplementation(async (req: RunViewParams) => {
        if (req.EntityName === "MJ: Template Contents") {
            return okResult([{ ID: "tc-1", TemplateText: "Signal: {{ description }}{{ existingSignalName }}" }]);
        }
        return okResult([]);
    });
}

describe("FactorJob failure notifications (Sonar: Recompute Run Failed)", () => {
    beforeEach(() => {
        notifyFactorJobFailedMock.mockClear();
        mockAgentAndBrief();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("notifies when SonarStartFactorJobAction detached run resolves with success: false", async () => {
        vi.spyOn(AgentRunner.prototype, "RunAgent").mockImplementation(async (opts) => {
            opts.onAgentRunCreated?.("agent-run-fail-1");
            return {
                success: false,
                agentRun: { ErrorMessage: "Model provider returned 503" },
            } as unknown as Awaited<ReturnType<AgentRunner["RunAgent"]>>;
        });

        const result = await new SonarStartFactorJobAction().Run(
            makeParams([{ Name: "Description", Value: "Churn velocity signal" }]),
        );
        expect(result.Success).toBe(true);

        // Flush microtask queue so detached .then() callback runs
        await new Promise((r) => setTimeout(r, 10));

        expect(notifyFactorJobFailedMock).toHaveBeenCalledTimes(1);
        expect(notifyFactorJobFailedMock).toHaveBeenCalledWith(
            expect.objectContaining({
                jobKind: "Commission",
                description: "Churn velocity signal",
                agentRunId: "agent-run-fail-1",
                errorMessage: "Model provider returned 503",
            }),
            CONTEXT_USER,
        );
    });

    it("does NOT notify when an in-flight factor job is intentionally cancelled", async () => {
        let resolveAgent!: (val: unknown) => void;
        vi.spyOn(AgentRunner.prototype, "RunAgent").mockImplementation(
            (opts) =>
                new Promise((resolve) => {
                    opts.onAgentRunCreated?.("agent-run-cancel-1");
                    resolveAgent = resolve;
                }) as ReturnType<AgentRunner["RunAgent"]>,
        );

        await new SonarStartFactorJobAction().Run(
            makeParams([{ Name: "Description", Value: "Cancelled signal" }]),
        );

        expect(cancelRun("agent-run-cancel-1")).toBe(true);
        resolveAgent({ success: false, agentRun: { ErrorMessage: "aborted" } });
        await new Promise((r) => setTimeout(r, 10));

        expect(notifyFactorJobFailedMock).not.toHaveBeenCalled();
    });

    it("notifies when SonarRefineFactorActionAction detached run rejects", async () => {
        const targetAction = {
            IsSaved: true,
            Name: "Activity Ratio",
            Code: "return { Value: 1, Explanation: 'ok' };",
            Load: vi.fn().mockResolvedValue(true),
        } as unknown as MJActionEntity;
        vi.spyOn(Metadata.prototype, "GetEntityObject").mockResolvedValue(targetAction);
        vi.spyOn(AgentRunner.prototype, "RunAgent").mockImplementation(async (opts) => {
            opts.onAgentRunCreated?.("agent-run-refine-err");
            throw new Error("Sandbox crashed");
        });

        await new SonarRefineFactorActionAction().Run(
            makeParams([
                { Name: "TargetActionID", Value: "11111111-1111-4111-8111-111111111111" },
                { Name: "Feedback", Value: "Guard nulls" },
            ]),
        );

        await new Promise((r) => setTimeout(r, 10));

        expect(notifyFactorJobFailedMock).toHaveBeenCalledTimes(1);
        expect(notifyFactorJobFailedMock).toHaveBeenCalledWith(
            expect.objectContaining({
                jobKind: "Refine",
                description: "Activity Ratio",
                targetActionId: "11111111-1111-4111-8111-111111111111",
                agentRunId: "agent-run-refine-err",
                errorMessage: "Sandbox crashed",
            }),
            CONTEXT_USER,
        );
    });

    it("notifies when SonarAuthorFactorAction fails synchronously", async () => {
        vi.spyOn(AgentRunner.prototype, "RunAgent").mockResolvedValue({
            success: false,
            agentRun: { ErrorMessage: "Compilation error in generated factor" },
        } as unknown as Awaited<ReturnType<AgentRunner["RunAgent"]>>);

        const res = await new SonarAuthorFactorAction().Run(
            makeParams([{ Name: "Description", Value: "Renewal decay factor" }]),
        );

        expect(res.Success).toBe(false);
        expect(notifyFactorJobFailedMock).toHaveBeenCalledTimes(1);
        expect(notifyFactorJobFailedMock).toHaveBeenCalledWith(
            expect.objectContaining({
                jobKind: "Author",
                description: "Renewal decay factor",
                errorMessage: "Compilation error in generated factor",
            }),
            CONTEXT_USER,
        );
    });
});
