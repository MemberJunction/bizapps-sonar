import { ChangeDetectionStrategy, Component, Input } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import type { ScoreContribution } from "../../core/services/score-read.service";

/**
 * "Why this score" — one score's per-signal breakdown: points, the raw → ranked chain, each
 * signal's share of the score, and the factor's own explanation when it recorded one.
 *
 * Presentation only. The contributions come from `ScoreReadService.contributionsForScore(s)`;
 * points are each signal's share of the already-computed score, so they add up to it.
 * Shared by the Engagement Manager drill-down and the record-level scores panel.
 */
@Component({
    selector: "sonar-score-breakdown",
    standalone: true,
    imports: [DecimalPipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: "./sonar-score-breakdown.component.html",
    styleUrls: ["../styles/sonar-shell.css", "./sonar-score-breakdown.component.css"],
})
export class SonarScoreBreakdownComponent {
    /** The score's contributions, largest first. */
    @Input() Contributions: ScoreContribution[] = [];
    /** The score being explained (0–100). */
    @Input() Score = 0;
    /** Rubric signals with no contribution row at all; shown as a warning under the breakdown. */
    @Input() MissingSignals: string[] = [];
    @Input() Loading = false;

    /** A signal's points: its share of the score. */
    public Points(contribution: ScoreContribution): number {
        return contribution.percentOfTotal * this.Score;
    }
}
