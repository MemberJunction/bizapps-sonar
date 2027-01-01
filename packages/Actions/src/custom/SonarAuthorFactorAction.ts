import { ActionResultSimple, RunActionParams } from "@memberjunction/actions-base";
import { BaseAction } from "@memberjunction/actions";
import { SonarActionBase } from "./SonarActionBase";
import { RegisterClass } from "@memberjunction/global";
import { AgentRunner } from "@memberjunction/ai-agents";
import { ACTIONSMITH, loadActionSmithAndFactorBrief } from "./actionsmith.shared";
import { notifyFactorJobFailed } from "@mj-biz-apps/sonar-engine";

/**
 * Sonar: Author Factor Action — the §5 escape hatch. When a signal can't be a declarative factor, this
 * hands a Sonar factor-action BRIEF + the operator's description to the stock ActionSmith agent (run
 * server-side via AgentRunner) and returns the Runtime action it authored (gated CodeApprovalStatus=
 * 'Pending'). ActionSmith is reused untouched — the brief is the only Sonar-specific part, so this never
 * forks ActionSmith's prompt. The Sonar Authoring Agent calls this as a tool for non-declarative signals.
 *
 * Input params:  Description (string — the signal in plain English), Context (optional string — anchor
 *                entity + available sources, to ground the code)
 * Output param:  Result (JSON: { actionId?, approvalStatus?, name?, message })
 */
@RegisterClass(BaseAction, "SonarAuthorFactorAction")
export class SonarAuthorFactorAction extends SonarActionBase {
    protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const description = this.getInput(params, "Description");
        if (!description) {
            return this.fail(params, "VALIDATION_ERROR", "Description is required (the signal to build, in plain English).");
        }
        const context = this.getInput(params, "Context");

        try {
            const { agent, content } = await loadActionSmithAndFactorBrief(
                { description, context: context ?? undefined },
                params.ContextUser,
            );
            if (!agent || !content) {
                return this.fail(params, "NOT_FOUND", `'${ACTIONSMITH}' agent not found in this environment.`);
            }
            const result = await new AgentRunner().RunAgent({
                agent,
                conversationMessages: [{ role: "user", content }],
                contextUser: params.ContextUser,
            });
            if (!result?.success) {
                const msg = this.errorOf(result) ?? "ActionSmith did not complete successfully.";
                if (params.ContextUser) {
                    await notifyFactorJobFailed(
                        { jobKind: "Author", description, errorMessage: msg },
                        params.ContextUser,
                    );
                }
                return this.fail(params, "ERROR", msg);
            }
            const out = this.resultOf(result);
            return this.ok(params, out.message, out);
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            if (params.ContextUser) {
                await notifyFactorJobFailed(
                    { jobKind: "Author", description, errorMessage: msg },
                    params.ContextUser,
                );
            }
            return this.fail(params, "ERROR", msg);
        }
    }

    /** Pull the authored-action facts off ActionSmith's payload (its self-write paths include these). */
    private resultOf(result: unknown): { actionId: string | null; approvalStatus: string | null; name: string | null; message: string } {
        const r = result as { payload?: Record<string, unknown>; agentRun?: { Message?: unknown } };
        const p = r.payload ?? {};
        const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
        const actionId = str(p["actionId"]);
        const approvalStatus = str(p["approvalStatus"]);
        const name = str(p["name"]);
        const reply = str(p["message"]) ?? str(r.agentRun?.Message);
        const message = reply ?? (actionId
            ? `Authored factor-action '${name ?? actionId}' (${approvalStatus ?? "Pending"} — needs human approval before it scores).`
            : "ActionSmith finished but did not report a persisted action.");
        return { actionId, approvalStatus, name, message };
    }

    private errorOf(result: unknown): string | null {
        const r = result as { agentRun?: { ErrorMessage?: unknown } };
        const e = r?.agentRun?.ErrorMessage;
        return typeof e === "string" && e.trim() ? e : null;
    }
}
