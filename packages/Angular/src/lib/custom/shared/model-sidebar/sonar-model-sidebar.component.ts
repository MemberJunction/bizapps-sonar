import { Component, EventEmitter, Input, OnInit, Output, computed, effect, inject, signal } from "@angular/core";
import { Metadata } from "@memberjunction/core";
import { SonarEngineBase } from "@mj-biz-apps/sonar-entities";
import { ScoreModelService } from "../../core/services/score-model.service";
import { CurrentModelService } from "../../core/services/current-model.service";
import { SonarDataBusService } from "../../core/services/sonar-data-bus.service";

/** A model row in the rail (enriched with the context an operator scans for). */
interface SidebarModel { id: string; name: string; status: string; anchorName: string; signals: number; }

/** Rank for status ordering — published models float to the top, archived sink to the bottom. */
const STATUS_RANK: Record<string, number> = { Active: 0, Paused: 1, Draft: 2, Archived: 99 };

/**
 * The Sonar model rail — the app's primary navigation. Scores are per-model, so picking a
 * model here sets the app-wide current model ({@link CurrentModelService}) that every surface
 * scopes to. Shared across surfaces (Overview, Model Builder, Engagement Manager); each host
 * listens to `select` to hydrate its own view, and may call {@link refresh} after creating/
 * publishing a model.
 *
 * Each row shows the model's status, anchor entity, and signal count so the operator can scan
 * the portfolio without opening each one. Rows are grouped published-first.
 */
@Component({
    standalone: false,
    selector: "sonar-model-sidebar",
    templateUrl: "./sonar-model-sidebar.component.html",
    styleUrls: ["../styles/sonar-shell.css", "./sonar-model-sidebar.component.css"],
})
export class SonarModelSidebarComponent implements OnInit {
    private readonly modelService = inject(ScoreModelService);
    private readonly current = inject(CurrentModelService);
    private readonly bus = inject(SonarDataBusService);

    /**
     * Keep every rail instance in sync, not just the host that made the change.
     *
     * Each surface renders its OWN sidebar instance, but only Model Builder called `refresh()` after a
     * mutation. So publishing or archiving a model left the Overview and Engagement rails showing the
     * old Status chip and signal count until their tab was rebuilt. Watching the `models` topic (which
     * a `config` publish also bumps) fixes that without every host having to remember to call refresh.
     */
    private seenModelsRevision: number | null = null;
    private readonly watchModelList = effect(() => {
        const revision = this.bus.revision({ topic: "models" });
        const seen = this.seenModelsRevision;
        this.seenModelsRevision = revision;
        if (seen === null || seen === revision) return;
        void this.refresh();
    });

    /** Whether to show the "+ New" affordance. Only the Model Builder can host the create
     *  flow, so read-only surfaces (Overview, Engagement Manager) pass false. */
    @Input() public createEnabled = true;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Emitted when the user picks a model (after the current-model selection is set). */
    @Output() public readonly select = new EventEmitter<string>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Emitted when the user clicks "New model". */
    @Output() public readonly create = new EventEmitter<void>();  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public readonly models = signal<SidebarModel[]>([]);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public readonly loaded = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Free-text filter over model names (only shown once the list is long enough to need it). */
    public readonly query = signal("");  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** The app-wide selection (read straight off the shared service signal). */
    public readonly selectedId = this.current.modelId;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Whether the models selector sidebar is expanded. */
    public readonly sidebarExpanded = this.current.sidebarExpanded;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    /** Whether the archived section is expanded in the sidebar. */
    public readonly showArchived = signal(false);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    /** Active (non-archived) models after the name filter is applied. */
    public readonly visibleModels = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const q = this.query().trim().toLowerCase();
        const all = this.models().filter((m) => m.status !== "Archived");
        return q ? all.filter((m) => m.name.toLowerCase().includes(q)) : all;
    });

    /** Archived models after the name filter is applied. */
    public readonly visibleArchivedModels = computed(() => {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const q = this.query().trim().toLowerCase();
        const archived = this.models().filter((m) => m.status === "Archived");
        return q ? archived.filter((m) => m.name.toLowerCase().includes(q)) : archived;
    });

    /** Total count of archived models (unfiltered, for the toggle badge). */
    public readonly archivedCount = computed(() => this.models().filter((m) => m.status === "Archived").length);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    public ngOnInit(): void {
        void this.refresh();
    }

    /** (Re)load the model list with its per-model context from SonarEngineBase cache. */
    public async refresh(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const models = await this.modelService.list();
        const signalsByModel = SonarEngineBase.Instance.GetSignalCountsByModel();
        const md = new Metadata();

        const rows = models.map((m) => {
            const anchor = md.Entities.find((e) => e.ID === m.AnchorEntityID);
            return {
                id: m.ID,
                name: m.Name,
                status: m.Status,
                anchorName: anchor?.DisplayName || anchor?.Name || "—",
                signals: signalsByModel.get(m.ID) ?? 0,
            } satisfies SidebarModel;
        });
        rows.sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9));
        this.models.set(rows);
        this.loaded.set(true);

        // If nothing is selected yet, default to the first model so surfaces aren't empty.
        if (!this.current.modelId() && rows.length > 0) this.pick(rows[0].id);
    }

    /** Select a model: set the shared current model, then notify the host. */
    public pick(id: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.current.select(id);
        this.select.emit(id);
    }

    /** Chip class for a model's status. */
    public statusClass(status: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (status === "Active") return "sonar-chip--healthy";
        if (status === "Draft") return "sonar-chip--watch";
        if (status === "Paused") return "sonar-chip--atrisk";
        return "";
    }

    /** Band-tone key for the compact status dot. */
    public statusTone(status: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (status === "Active") return "healthy";
        if (status === "Draft") return "watch";
        if (status === "Paused") return "atrisk";
        if (status === "Archived") return "archived";
        return "watch";
    }

    public toggleArchived(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.showArchived.update((v) => !v);
    }
}
