import { Injectable, signal } from "@angular/core";
import { Metadata, RunView, UserInfo } from "@memberjunction/core";

interface EnvironmentLookupRow {
    ID: string;
    IsDefault: boolean | null;
    Name: string | null;
}

/** The seeded Sonar Authoring Agent (Loop). See scripts/seed-authoring-agent.mjs — it's created with
 *  this fixed GUID on every install (the seed-hardcoded-UUID convention), so it exists everywhere. */
const SONAR_AUTHORING_AGENT_ID = "CF1D58BA-451E-4515-89BD-AC3F16A19534";
const ENVIRONMENT_ENTITY = "MJ: Environments";
/** Remembers the active conversation across a full page reload (so the thread resumes). */
const STORAGE_KEY = "sonar-assistant-conversation-id";
/** Remembers the docked panel width across reloads. */
const WIDTH_KEY = "sonar-assistant-panel-width";
/** Panel width bounds (px) — keep it usable but never more than ~half the viewport. */
const MIN_WIDTH = 320;
const MAX_WIDTH = 760;
const DEFAULT_WIDTH = 440;

/** Clamp a width to the allowed range (and discard NaN). */
function clampWidth(px: number): number {
    if (!Number.isFinite(px)) return DEFAULT_WIDTH;
    return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(px)));
}

/**
 * App-scoped state for the Sonar copilot. The floating launcher embeds MJ's native
 * <mj-conversation-chat-area>, which owns the transcript, streaming, persistence, and multi-turn — so
 * this service just holds the few bindings that must survive the launcher being recreated on a
 * host-surface re-render: the open/closed flag and the active conversation id (persisted to localStorage
 * so a reload resumes the same thread). The agent produces DRAFTS only. See plans/agentic-authoring.md §12.
 */
@Injectable({ providedIn: "root" })
export class SonarAssistantConversationService {
    /** Whether the docked panel is expanded — kept here so it survives a host-surface re-render.
     *  Collapsed (false) shows just the reopen tab. */
    public readonly open = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Docked-panel width (px), restored from localStorage and persisted on resize. */
    public readonly width = signal<number>(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        clampWidth(Number(localStorage.getItem(WIDTH_KEY) ?? DEFAULT_WIDTH)),
    );

    /** Set + persist the panel width (clamped to the usable range). */
    public setWidth(px: number): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const w = clampWidth(px);
        this.width.set(w);
        try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* best-effort */ }
    }

    constructor() {
        // Resolve the environment id at runtime rather than pinning a literal — see the field comment.
        void this.resolveDefaultEnvironment();
    }

    /** The Sonar Authoring Agent the chat routes the first message to. */
    public readonly agentId = SONAR_AUTHORING_AGENT_ID;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** MJ's Default environment for new conversations. Resolved at runtime (null until then) because
     *  MJ generates the environment id per install — a hardcoded GUID wouldn't exist on any other
     *  deployment, which is exactly what an installable Open App targets. */
    public readonly environmentId = signal<string | null>(null);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Active conversation id — restored from localStorage so the thread continues across reloads;
     *  set when the chat creates a new conversation (conversationCreated). */
    public readonly chatConversationId = signal<string | null>(localStorage.getItem(STORAGE_KEY));  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Current user for the chat component (it needs the UserInfo, not just an id). */
    public get currentUser(): UserInfo { return new Metadata().CurrentUser; }  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Look up MJ's Default environment in a single projected RunView (prefers IsDefault=1, falls back to Name='Default'). */
    private async resolveDefaultEnvironment(): Promise<void> {
        const res = await new RunView().RunView<EnvironmentLookupRow>({
            EntityName: ENVIRONMENT_ENTITY,
            ExtraFilter: "IsDefault = 1 OR Name = 'Default'",
            Fields: ["ID", "IsDefault", "Name"],
            MaxRows: 5,
            ResultType: "simple",
        });
        if (!res.Success) return;
        const rows = res.Results ?? [];
        const match = rows.find((r) => r.IsDefault) ?? rows.find((r) => r.Name === "Default") ?? rows[0];
        if (match?.ID) this.environmentId.set(match.ID);
    }

    /** Persist the conversation the chat just created so a reload resumes the same thread. */
    public rememberChatConversation(id: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!id) return;
        this.chatConversationId.set(id);
        try { localStorage.setItem(STORAGE_KEY, id); } catch { /* best-effort */ }
    }
}
