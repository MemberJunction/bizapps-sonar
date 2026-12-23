import { Injectable, signal } from "@angular/core";
import { Metadata, RunView, UserInfo } from "@memberjunction/core";
import { UserInfoEngine } from "@memberjunction/core-entities";

interface EnvironmentLookupRow {
    ID: string;
    IsDefault: boolean | null;
    Name: string | null;
}

/** The seeded Sonar Authoring Agent (Loop). See scripts/seed-authoring-agent.mjs — it's created with
 *  this fixed GUID on every install (the seed-hardcoded-UUID convention), so it exists everywhere. */
const SONAR_AUTHORING_AGENT_ID = "CF1D58BA-451E-4515-89BD-AC3F16A19534";
const ENVIRONMENT_ENTITY = "MJ: Environments";
/** Remembers the active conversation across reloads and workspaces via MJ: User Settings. */
const STORAGE_KEY = "sonar.assistant.conversationId";
/** Remembers the docked panel width across reloads and workspaces via MJ: User Settings. */
const WIDTH_KEY = "sonar.assistant.panelWidth";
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
 * host-surface re-render: the open/closed flag, panel width, and active conversation id (persisted via
 * {@link UserInfoEngine} so reloads and Web/Desktop workspaces resume the same thread). The agent
 * produces DRAFTS only. See plans/agentic-authoring.md §12.
 */
@Injectable({ providedIn: "root" })
export class SonarAssistantConversationService {
    private preferencesLoaded = false;
    private widthDirty = false;
    private conversationDirty = false;
    private readonly loadPromise: Promise<void>;

    /** Whether the docked panel is expanded — kept here so it survives a host-surface re-render.
     *  Collapsed (false) shows just the reopen tab. */
    public readonly open = signal(false);

    /** Docked-panel width (px), restored from UserInfoEngine and persisted on resize. */
    public readonly width = signal<number>(this.readWidth() ?? DEFAULT_WIDTH);

    /** The Sonar Authoring Agent the chat routes the first message to. */
    public readonly agentId = SONAR_AUTHORING_AGENT_ID;
    /** MJ's Default environment for new conversations. Resolved at runtime (null until then) because
     *  MJ generates the environment id per install — a hardcoded GUID wouldn't exist on any other
     *  deployment, which is exactly what an installable Open App targets. */
    public readonly environmentId = signal<string | null>(null);
    /** Active conversation id — restored from UserInfoEngine so the thread continues across reloads
     *  and workspaces; set when the chat creates a new conversation (conversationCreated). */
    public readonly chatConversationId = signal<string | null>(this.readConversationId());

    constructor() {
        this.loadPromise = this.hydratePreferences();
        // Resolve the environment id at runtime rather than pinning a literal — see the field comment.
        void this.resolveDefaultEnvironment();
    }

    /** Resolves once UserInfoEngine has loaded and any saved preferences have been hydrated. */
    public EnsureLoaded(): Promise<void> {
        return this.loadPromise;
    }

    /** Set + persist the panel width (clamped to the usable range). */
    public setWidth(px: number): void {
        const w = clampWidth(px);
        this.widthDirty = true;
        this.width.set(w);
        if (this.preferencesLoaded) {
            this.persistWidth(w);
        }
    }

    /** Current user for the chat component (it needs the UserInfo, not just an id). */
    public get currentUser(): UserInfo { return new Metadata().CurrentUser; }

    private async hydratePreferences(): Promise<void> {
        try {
            await UserInfoEngine.Instance.Config(false);
        } catch {
            // UserInfoEngine unavailable — keep in-memory state.
        }
        this.preferencesLoaded = true;
        if (this.widthDirty) {
            this.persistWidth(this.width());
        } else {
            const storedWidth = this.readWidth();
            if (storedWidth !== null) {
                this.width.set(storedWidth);
            }
        }
        if (this.conversationDirty) {
            const currentId = this.chatConversationId();
            if (currentId) {
                this.persistConversationId(currentId);
            }
        } else {
            const storedId = this.readConversationId();
            if (storedId !== null) {
                this.chatConversationId.set(storedId);
            }
        }
    }

    private persistWidth(w: number): void {
        try {
            UserInfoEngine.Instance.SetSettingDebounced(WIDTH_KEY, String(w));
        } catch {
            // UserInfoEngine unavailable — in-memory width still works.
        }
    }

    private persistConversationId(id: string): void {
        try {
            UserInfoEngine.Instance.SetSettingDebounced(STORAGE_KEY, id);
        } catch {
            // UserInfoEngine unavailable — in-memory conversation id still works.
        }
    }

    private readWidth(): number | null {
        try {
            const raw = UserInfoEngine.Instance.GetSetting(WIDTH_KEY);
            return raw ? clampWidth(Number(raw)) : null;
        } catch {
            return null;
        }
    }

    private readConversationId(): string | null {
        try {
            const raw = UserInfoEngine.Instance.GetSetting(STORAGE_KEY);
            return raw && raw.length > 0 ? raw : null;
        } catch {
            return null;
        }
    }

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
    public rememberChatConversation(id: string): void {
        if (!id) return;
        this.conversationDirty = true;
        this.chatConversationId.set(id);
        if (this.preferencesLoaded) {
            this.persistConversationId(id);
        }
    }
}
