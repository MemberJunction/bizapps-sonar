import { Injectable } from "@angular/core";
import { Metadata } from "@memberjunction/core";
import { ActionEngineBase } from "@memberjunction/actions-base";
import { GraphQLActionClient, GraphQLDataProvider } from "@memberjunction/graphql-dataprovider";
import { extractActionResult } from "./action-result.util";

/** Invoked by registered Name; the engine resolves the ID at runtime (no hardcoded UUID). */
const ACTION_LIST_FACTOR_ACTIONS = "Sonar: List Factor Actions";

/** A factor-action's self-description (mirrors the engine-side FactorActionContract). What the
 *  builder's "What this signal does" panel renders so an action isn't a black box. */
export interface FactorActionContract {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    measures: string;
    reads: string[];
    output: { unit?: string; min?: number; max?: number; higherIsBetter: boolean; sample?: number };
    cost: { deterministic: boolean; externalCalls: boolean; expensive: boolean };
    /** Present when the action is LLM-backed: the registered AIPrompt name driving it. Enables the
     *  builder's view/edit/test prompt panel. */
    promptName?: string;
    /** Typed config the builder renders + validates (mirrors the engine-side FactorParamSpec). When
     *  present, the builder uses THIS over the action's raw MJ Action Params rows. */
    params?: FactorParamSpec[];
}

/** Typed config a factor-action exposes — a toolbox, not a shape (see plans/factor-param-schema.md).
 *  The only data-reference kind is `wired-source-ref` (a source already wired into the model), so
 *  "point at any table" is unrepresentable. Serializes down to scalar ActionParamsJSON.params. */
export type FactorParamSpec =  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    | { name: string; label?: string; kind: "wired-source-ref"; required: boolean }
    | { name: string; label?: string; kind: "source-fields-ref"; sourceParam: string; columnTypes?: Array<"text" | "date" | "number">; min?: number; max?: number; required: boolean }
    | { name: string; label?: string; kind: "number"; min?: number; max?: number; step?: number; required: boolean; default?: number }
    | { name: string; label?: string; kind: "enum"; values: string[]; required: boolean; default?: string }
    | { name: string; label?: string; kind: "boolean"; default?: boolean }
    | { name: string; label?: string; kind: "source-text-projection"; sourceParam: string }
    | { name: string; label?: string; kind: "string"; maxLen?: number; required: boolean };

/** One configurable (behavioral) param of a factor-action → one field in the builder form. */
export interface FactorActionParam {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    name: string;
    description: string | null;
    isRequired: boolean;
    defaultValue: string | null;
}

/** A factor-action available in the "custom signal" catalog. `kind`/`approvalStatus` let the Signal
 *  Studio split Review (AI-authored, pending) from the Library (compiled + approved). */
export interface FactorAction {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    id: string;
    name: string;
    description: string | null;
    contract: FactorActionContract;
    params: FactorActionParam[];
    kind: "compiled" | "runtime";
    approvalStatus: string | null;
}

/** Shape returned by the "Sonar: List Factor Actions" describe-endpoint (keyed on actionId). */
interface CatalogEntry {
    actionId: string;
    name: string;
    description: string | null;
    contract: FactorActionContract;
    params: FactorActionParam[];
    kind?: "compiled" | "runtime";
    approvalStatus?: string | null;
}

/**
 * Lists the factor-actions available to the builder's "custom signal" mode by calling the
 * `Sonar: List Factor Actions` describe-endpoint (plans/action-factors.md §12). The endpoint joins
 * each action's code-declared **contract** (what it measures / reads / outputs / costs) with its MJ
 * Action record + behavioral params — so the UI gets the contract it needs to NOT be a black box.
 * (Replaces the earlier approach of reverse-engineering the catalog from raw Action Param rows,
 * which had no access to the contract.)
 */
@Injectable({ providedIn: "root" })
export class ActionCatalogService {
    private cache: FactorAction[] | null = null;
    private readonly actionIdCache = new Map<string, string>();

    /** The factor-action catalog (cached after first load). Empty on any failure (the builder
     *  shows a graceful "no factor-actions" message). */
    public async listFactorActions(forceRefresh = false): Promise<FactorAction[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (this.cache && !forceRefresh) {
            return this.cache;
        }
        const actionId = await this.resolveActionId(ACTION_LIST_FACTOR_ACTIONS);
        if (!actionId) {
            return [];
        }
        const result = await this.actionClient().RunAction(actionId, []);
        if (!result.Success) {
            return [];
        }
        const entries = extractActionResult<CatalogEntry[]>(result) ?? [];
        const catalog = entries.map((e) => ({
            id: e.actionId,
            name: e.name,
            description: e.description,
            contract: e.contract,
            params: e.params ?? [],
            kind: e.kind ?? "compiled",
            approvalStatus: e.approvalStatus ?? null,
        }));
        this.cache = catalog;
        return catalog;
    }

    /** A GraphQLActionClient over the app's active data provider. */
    private actionClient(): GraphQLActionClient {
        return new GraphQLActionClient(Metadata.Provider as GraphQLDataProvider);
    }

    /** Resolve (and cache) an Action's ID from its registered Name (no hardcoded UUID). If the
     *  action isn't in the client's cached catalog — e.g. it was just synced this session — force a
     *  one-time refresh from the server before giving up, so a newly-added factor-action shows up
     *  without an app reload. */
    private async resolveActionId(name: string): Promise<string | null> {
        const cached = this.actionIdCache.get(name);
        if (cached) return cached;
        const provider = Metadata.Provider as GraphQLDataProvider;
        await ActionEngineBase.Instance.Config(false, provider.CurrentUser, provider);
        let action = ActionEngineBase.Instance.Actions.find((a) => a.Name === name);
        if (!action) {
            await ActionEngineBase.Instance.Config(true, provider.CurrentUser, provider);
            action = ActionEngineBase.Instance.Actions.find((a) => a.Name === name);
        }
        if (action) this.actionIdCache.set(name, action.ID);
        return action?.ID ?? null;
    }
}
