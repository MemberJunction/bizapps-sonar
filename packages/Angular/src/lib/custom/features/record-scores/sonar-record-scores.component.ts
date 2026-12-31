import { ChangeDetectionStrategy, Component, Input, inject, signal } from "@angular/core";
import { DatePipe } from "@angular/common";
import { Metadata } from "@memberjunction/core";
import { SharedGenericModule } from "@memberjunction/ng-shared-generic";
import { ScoreReadService, type RecordScore, type ScoreContribution, type TrendDirection } from "../../core/services/score-read.service";
import { SonarScoreBreakdownComponent } from "../../shared/score-breakdown/sonar-score-breakdown.component";

/**
 * Every Sonar score ONE record holds — one card per live scoring model, each expandable to its
 * "why this score" breakdown.
 *
 * Generic on purpose: it takes an entity name and a record ID and knows nothing about which
 * entity that is. Sonar does not contribute it to any form itself; a downstream app that knows
 * its anchor entities (e.g. People, Organizations) wraps it in a form-panel contribution.
 */
@Component({
    selector: "sonar-record-scores",
    standalone: true,
    imports: [DatePipe, SharedGenericModule, SonarScoreBreakdownComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: "./sonar-record-scores.component.html",
    styleUrls: ["../../shared/styles/sonar-shell.css", "./sonar-record-scores.component.css"],
})
export class SonarRecordScoresComponent {
    private readonly scoreRead = inject(ScoreReadService);
    private entityName: string | null = null;
    private recordId: string | null = null;
    private loadToken = 0;

    public readonly Loading = signal(false);
    public readonly ErrorMessage = signal<string | null>(null);
    public readonly Scores = signal<RecordScore[]>([]);
    public readonly Expanded = signal<ReadonlySet<string>>(new Set());
    private readonly contributions = signal<ReadonlyMap<string, ScoreContribution[]>>(new Map());

    /** The anchor entity's name, e.g. "MJ_BizApps_Common: People". */
    @Input() set EntityName(value: string | null) {
        this.entityName = value;
        void this.load();
    }
    get EntityName(): string | null { return this.entityName; }

    /** The record's primary key value. */
    @Input() set RecordID(value: string | null) {
        this.recordId = value;
        void this.load();
    }
    get RecordID(): string | null { return this.recordId; }

    public IsExpanded(scoreId: string): boolean {
        return this.Expanded().has(scoreId);
    }

    public Toggle(scoreId: string): void {
        const next = new Set(this.Expanded());
        if (!next.delete(scoreId)) next.add(scoreId);
        this.Expanded.set(next);
    }

    public ContributionsFor(scoreId: string): ScoreContribution[] {
        return this.contributions().get(scoreId) ?? [];
    }

    public TrendArrow(direction: TrendDirection | null): string {
        return direction === "Up" ? "▲" : direction === "Down" ? "▼" : "•";
    }

    public TrendTone(direction: TrendDirection | null): string {
        return direction === "Up" ? "pos" : direction === "Down" ? "neg" : "faint";
    }

    /** Load this record's scores and every breakdown; the first card opens. */
    private async load(): Promise<void> {
        const token = ++this.loadToken;
        const entityId = this.resolveEntityId();
        if (!entityId || !this.recordId) {
            // A read still in flight is now stale and its finally won't clear these, so clear them here.
            this.Loading.set(false);
            this.ErrorMessage.set(null);
            this.reset([]);
            return;
        }
        this.Loading.set(true);
        this.ErrorMessage.set(null);
        try {
            const scores = await this.scoreRead.scoresForRecord(entityId, this.recordId);
            const breakdowns = await this.scoreRead.contributionsForScores(scores.map((s) => s.scoreId));
            if (token !== this.loadToken) return;
            this.reset(scores, breakdowns);
        } catch (e) {
            if (token !== this.loadToken) return;
            this.ErrorMessage.set(e instanceof Error ? e.message : "Could not load Sonar scores.");
        } finally {
            if (token === this.loadToken) this.Loading.set(false);
        }
    }

    private reset(scores: RecordScore[], breakdowns: ReadonlyMap<string, ScoreContribution[]> = new Map()): void {
        this.Scores.set(scores);
        this.contributions.set(breakdowns);
        this.Expanded.set(new Set(scores.length > 0 ? [scores[0].scoreId] : []));
    }

    private resolveEntityId(): string | null {
        if (!this.entityName) return null;
        return new Metadata().EntityByName(this.entityName)?.ID ?? null;
    }
}
