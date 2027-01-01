import { RunView, UserInfo } from "@memberjunction/core";
import { AgentRunner } from "@memberjunction/ai-agents";
import { MJAIAgentEntityExtended } from "@memberjunction/ai-core-plus";
import { TemplateEngineServer } from "@memberjunction/templates";

/** The stock code-writing agent, reused untouched across the factor-authoring actions. */
export const ACTIONSMITH = "ActionSmith";

/** Declarative `MJ: AI Prompts` name for the unified Sonar factor-action authoring brief. */
export const FACTOR_BRIEF_PROMPT_NAME = "Sonar Factor Action Brief";

const AI_PROMPTS_ENTITY = "MJ: AI Prompts";
const TEMPLATE_CONTENTS_ENTITY = "MJ: Template Contents";

interface PromptLookupRow {
    ID: string;
    TemplateID: string | null;
}

interface TemplateContentRow {
    ID: string;
    TemplateText: string | null;
}

/** Variables interpolated into the `Sonar Factor Action Brief` Nunjucks template. */
export interface FactorBriefVariables {
    /** Plain-English description of a new signal to author (commission / start-job flows). */
    description?: string;
    /** Optional anchor + related-entity context grounding a new signal. */
    context?: string;
    /** Name of an existing factor-action being refined (refine flow). */
    existingSignalName?: string;
    /** Reviewer feedback describing what to change (refine flow). */
    feedback?: string;
    /** Current JavaScript implementation of the signal being refined (refine flow). */
    currentCode?: string;
}

/** Load ActionSmith and the `Sonar Factor Action Brief` prompt metadata in one batched RunViews call. */
async function loadActionSmithAndPromptRow(
    contextUser: UserInfo | undefined,
): Promise<{ agent: MJAIAgentEntityExtended | null; prompt: PromptLookupRow | null }> {
    const escapedPromptName = FACTOR_BRIEF_PROMPT_NAME.replace(/'/g, "''");
    const results = await new RunView().RunViews(
        [
            { EntityName: "MJ: AI Agents", ExtraFilter: `Name='${ACTIONSMITH}'`, ResultType: "entity_object" },
            {
                EntityName: AI_PROMPTS_ENTITY,
                ExtraFilter: `Name='${escapedPromptName}'`,
                Fields: ["ID", "TemplateID"],
                MaxRows: 1,
                ResultType: "simple",
            },
        ],
        contextUser,
    );
    const agentRes = results[0];
    const promptRes = results[1];
    const agent = agentRes?.Success ? (agentRes.Results?.[0] as MJAIAgentEntityExtended | undefined) ?? null : null;
    if (agent) {
        agent.InjectNotes = false;
        agent.InjectExamples = false;
    }
    const prompt = promptRes?.Success ? (promptRes.Results?.[0] as PromptLookupRow | undefined) ?? null : null;
    return { agent, prompt };
}

/** Load the active template text for the `Sonar Factor Action Brief` prompt and render it via Nunjucks. */
async function renderBriefFromPromptRow(
    prompt: PromptLookupRow | null,
    variables: FactorBriefVariables,
    contextUser: UserInfo | undefined,
): Promise<string> {
    if (!prompt) {
        throw new Error(`AI prompt '${FACTOR_BRIEF_PROMPT_NAME}' not found. Sync metadata/prompts/ before authoring factor actions.`);
    }
    if (!prompt.TemplateID) {
        throw new Error(`AI prompt '${FACTOR_BRIEF_PROMPT_NAME}' has no linked template.`);
    }
    const escapedTemplateId = prompt.TemplateID.replace(/'/g, "''");
    const contentRes = await new RunView().RunView<TemplateContentRow>(
        {
            EntityName: TEMPLATE_CONTENTS_ENTITY,
            ExtraFilter: `TemplateID='${escapedTemplateId}'`,
            Fields: ["ID", "TemplateText"],
            OrderBy: "Priority ASC",
            MaxRows: 1,
            ResultType: "simple",
        },
        contextUser,
    );
    const templateText = contentRes.Success ? contentRes.Results?.[0]?.TemplateText ?? null : null;
    if (!templateText) {
        throw new Error(`AI prompt '${FACTOR_BRIEF_PROMPT_NAME}' template has no content row.`);
    }
    // Plain-text prompt handed to ActionSmith — disable HTML autoescaping so JS operators/quotes stay verbatim.
    const templateVars: Record<string, unknown> = { ...variables };
    const rendered = await TemplateEngineServer.Instance.RenderTemplateSimple(templateText, templateVars, {
        autoescape: false,
        ContextUser: contextUser,
    });
    if (!rendered.Success || rendered.Output == null) {
        throw new Error(`Failed to render '${FACTOR_BRIEF_PROMPT_NAME}': ${rendered.Message ?? "unknown template error"}`);
    }
    return rendered.Output;
}

/** Load ActionSmith; disable note/example injection (embeddings may be unconfigured server-side). */
export async function loadActionSmith(contextUser: UserInfo | undefined): Promise<MJAIAgentEntityExtended | null> {
    const rv = await new RunView().RunView<MJAIAgentEntityExtended>(
        { EntityName: "MJ: AI Agents", ExtraFilter: `Name='${ACTIONSMITH}'`, ResultType: "entity_object" },
        contextUser,
    );
    const agent = rv.Success ? rv.Results?.[0] : undefined;
    if (!agent) return null;
    agent.InjectNotes = false;
    agent.InjectExamples = false;
    return agent;
}

/**
 * Load the declarative `Sonar Factor Action Brief` (`MJ: AI Prompts` + `MJ: Template Contents`) and
 * render it with Nunjucks (`autoescape: false`). Used by all factor-authoring actions so the brief lives
 * in a single metadata source of truth instead of duplicated TypeScript constants.
 */
export async function renderFactorBrief(
    variables: FactorBriefVariables,
    contextUser: UserInfo | undefined,
): Promise<string> {
    const escapedPromptName = FACTOR_BRIEF_PROMPT_NAME.replace(/'/g, "''");
    const promptRes = await new RunView().RunView<PromptLookupRow>(
        {
            EntityName: AI_PROMPTS_ENTITY,
            ExtraFilter: `Name='${escapedPromptName}'`,
            Fields: ["ID", "TemplateID"],
            MaxRows: 1,
            ResultType: "simple",
        },
        contextUser,
    );
    const prompt = promptRes.Success ? promptRes.Results?.[0] ?? null : null;
    return renderBriefFromPromptRow(prompt, variables, contextUser);
}

/**
 * Load ActionSmith and render the `Sonar Factor Action Brief` prompt, batching the initial agent + prompt
 * lookups into a single `RunViews` call. Returns `agent: null` if ActionSmith is unavailable so callers can
 * preserve their `NOT_FOUND` response before touching template contents.
 */
export async function loadActionSmithAndFactorBrief(
    variables: FactorBriefVariables,
    contextUser: UserInfo | undefined,
): Promise<{ agent: MJAIAgentEntityExtended | null; content: string | null }> {
    const { agent, prompt } = await loadActionSmithAndPromptRow(contextUser);
    if (!agent) {
        return { agent: null, content: null };
    }
    const content = await renderBriefFromPromptRow(prompt, variables, contextUser);
    return { agent, content };
}

/**
 * Process-wide registry of in-flight ActionSmith runs → their AbortController, so a cancel request from
 * the browser (a separate request, no held handle) can stop the right run. Keyed by AgentRunID, which the
 * caller already has. Entries are added when the run row is created and removed when it settles, so a
 * stale id simply isn't found (→ the cancel action falls back to flipping the run row). In-process only:
 * behind a load balancer the cancel must hit the SAME instance that started the run — fine for Sonar's
 * single MJAPI, and the row-flip fallback covers the rest.
 */
const ACTIVE_RUNS = new Map<string, AbortController>();

/** Abort an in-flight run if this process owns it. Returns true if a live controller was found+aborted. */
export function cancelRun(agentRunId: string): boolean {
    const controller = ACTIVE_RUNS.get(agentRunId);
    if (!controller) return false;
    controller.abort();
    return true;
}

/**
 * Fire ActionSmith WITHOUT awaiting completion and resolve with its AgentRunID as soon as the run row
 * exists (the `onAgentRunCreated` hook). The run keeps executing server-side after we return. A fresh
 * AbortController is registered under that id (see {@link cancelRun}) so the Studio can cancel it. If
 * `onComplete` is supplied it runs AFTER the agent finishes successfully (post-processing, e.g. the
 * refine transplant) — UNLESS the run was aborted (a cancelled refine must not transplant a half-baked
 * rewrite). If `onFailure` is supplied it runs when the agent fails (resolves with `success: false` or
 * rejects) and was NOT aborted, enabling Unified Inbox failure alerts. Callback errors are swallowed so
 * they can't crash the host process. A 20s safety net unblocks the caller if the hook never fires.
 */
export async function fireActionSmithDetached(opts: {
    agent: MJAIAgentEntityExtended;
    content: string;
    contextUser: UserInfo | undefined;
    onComplete?: () => Promise<void>;
    onFailure?: (errorMessage: string, agentRunId: string | null) => Promise<void>;
}): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
        let settled = false;
        const done = (id: string | null) => { if (!settled) { settled = true; resolve(id); } };
        const controller = new AbortController();
        let runId: string | null = null;
        new AgentRunner()
            .RunAgent({
                agent: opts.agent,
                conversationMessages: [{ role: "user", content: opts.content }],
                contextUser: opts.contextUser,
                cancellationToken: controller.signal,
                onAgentRunCreated: (id: string) => { runId = id; ACTIVE_RUNS.set(id, controller); done(id); },
            })
            .then(async (result) => {
                if (controller.signal.aborted) return;
                if (result && result.success === false) {
                    if (opts.onFailure) {
                        const agentRun = (result as { agentRun?: { ErrorMessage?: unknown } }).agentRun;
                        const errMsg =
                            typeof agentRun?.ErrorMessage === "string" && agentRun.ErrorMessage.trim()
                                ? agentRun.ErrorMessage
                                : "ActionSmith factor job did not complete successfully.";
                        await opts.onFailure(errMsg, runId);
                    }
                    return;
                }
                if (opts.onComplete) await opts.onComplete();
            })
            .catch(async (err: unknown) => {
                /* run failure surfaces via AIAgentRun.Status='Failed' (polled by the Studio) */
                if (!controller.signal.aborted && opts.onFailure) {
                    const errMsg = err instanceof Error ? err.message : String(err);
                    try {
                        await opts.onFailure(errMsg, runId);
                    } catch {
                        // Never allow notification callback errors to surface as unhandled rejections
                    }
                }
            })
            .finally(() => { if (runId) ACTIVE_RUNS.delete(runId); });
        setTimeout(() => done(null), 20000);
    });
}
