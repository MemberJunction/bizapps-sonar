import { Injectable, signal } from "@angular/core";
import { UserInfoEngine } from "@memberjunction/core-entities";

/**
 * The app-wide "current model" selection — the primary navigation context for Sonar
 * (scores are per-model, so every surface is scoped to one model at a time). Persisted via
 * {@link UserInfoEngine} (`MJ: User Settings`) so the selection sticks across surfaces, reloads,
 * and Web/Desktop workspaces without browser-storage coupling. The model sidebar writes it;
 * Overview / Model Builder / Engagement Manager read it.
 */
@Injectable({ providedIn: "root" })
export class CurrentModelService {
    private static readonly KEY = "sonar.currentModelId";

    private preferencesLoaded = false;
    private userDirty = false;
    private readonly loadPromise: Promise<void>;

    /** The selected ScoreModel ID, or null when nothing is chosen yet. */
    public readonly modelId = signal<string | null>(this.read());

    /** Whether the models selector sidebar is expanded. */
    public readonly sidebarExpanded = signal<boolean>(true);

    constructor() {
        this.loadPromise = this.hydratePreferences();
    }

    /** Resolves once UserInfoEngine has loaded and any saved selection has been hydrated. */
    public EnsureLoaded(): Promise<void> {
        return this.loadPromise;
    }

    /** Toggle the models sidebar. */
    public toggleSidebar(): void {
        this.sidebarExpanded.set(!this.sidebarExpanded());
    }

    /** Collapse the models sidebar. */
    public collapseSidebar(): void {
        this.sidebarExpanded.set(false);
    }

    /** Expand the models sidebar. */
    public expandSidebar(): void {
        this.sidebarExpanded.set(true);
    }

    /** Select a model (or clear). Persists across reloads and workspaces via UserInfoEngine. */
    public select(id: string | null): void {
        this.userDirty = true;
        this.modelId.set(id);
        if (this.preferencesLoaded) {
            this.persist(id);
        }
    }

    private async hydratePreferences(): Promise<void> {
        try {
            await UserInfoEngine.Instance.Config(false);
        } catch {
            // UserInfoEngine unavailable (uninitialized / SSR / tests) — keep in-memory selection.
        }
        this.preferencesLoaded = true;
        if (this.userDirty) {
            this.persist(this.modelId());
        } else {
            const stored = this.read();
            if (stored !== null) {
                this.modelId.set(stored);
            }
        }
    }

    private persist(id: string | null): void {
        try {
            UserInfoEngine.Instance.SetSettingDebounced(CurrentModelService.KEY, id ?? "");
        } catch {
            // UserInfoEngine unavailable (uninitialized / SSR / tests) — in-memory selection still works.
        }
    }

    private read(): string | null {
        try {
            const raw = UserInfoEngine.Instance.GetSetting(CurrentModelService.KEY);
            return raw && raw.length > 0 ? raw : null;
        } catch {
            return null;
        }
    }
}
