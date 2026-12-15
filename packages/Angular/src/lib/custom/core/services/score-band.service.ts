import { Injectable } from "@angular/core";
import { CompositeKey, Metadata } from "@memberjunction/core";
import { mjBizAppsSonarScoreBandSetEntity, mjBizAppsSonarScoreBandEntity, SonarEngineBase } from "@mj-biz-apps/sonar-entities";

const SCORE_BAND_SET = "MJ_BizApps_Sonar: Score Band Sets";
const SCORE_BAND = "MJ_BizApps_Sonar: Score Bands";

/** Fields for one band row (maps to ScoreBand). */
export interface BandInput {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    /** Present when updating an existing band; omit to create a new one. */
    id?: string;
    bandSetID: string;
    label: string;
    minScore: number;
    maxScore: number;
    severity: number;
    colorHex: string;
    isTerminal: boolean;
}

/**
 * Data access for Score Band Sets and their bands. A model references a set via
 * ScoreModel.BandSetID; at recompute the engine maps each score to the band whose
 * [MinScore, MaxScore] contains it.
 */
@Injectable({ providedIn: "root" })
export class ScoreBandService {
    private readonly md = new Metadata();

    /** All band sets (served from SonarEngineBase cache, sorted alphabetically by Name). */
    public async listSets(): Promise<mjBizAppsSonarScoreBandSetEntity[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await SonarEngineBase.Instance.Config(false);
        return [...SonarEngineBase.Instance.ScoreBandSets].sort((a, b) =>
            (a.Name ?? "").localeCompare(b.Name ?? ""),
        );
    }

    /** Create or update a band set's identity (Name/Description). Returns the saved set. */
    public async saveSet(input: { id?: string; name: string; description?: string }): Promise<mjBizAppsSonarScoreBandSetEntity | null> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const set = input.id
            ? await this.md.GetEntityObject<mjBizAppsSonarScoreBandSetEntity>(SCORE_BAND_SET, CompositeKey.FromID(input.id))
            : await this.md.GetEntityObject<mjBizAppsSonarScoreBandSetEntity>(SCORE_BAND_SET);
        if (!input.id) set.NewRecord();
        set.Name = input.name;
        if (input.description !== undefined) set.Description = input.description;
        return (await set.Save()) ? set : null;
    }

    /** The bands in a set, low score to high (served from SonarEngineBase cache). */
    public async getBands(bandSetID: string): Promise<mjBizAppsSonarScoreBandEntity[]> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        await SonarEngineBase.Instance.Config(false);
        return SonarEngineBase.Instance.GetBandsForBandSet(bandSetID);
    }

    /** Create or update one band. */
    public async saveBand(input: BandInput): Promise<mjBizAppsSonarScoreBandEntity | null> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const band = input.id
            ? await this.md.GetEntityObject<mjBizAppsSonarScoreBandEntity>(SCORE_BAND, CompositeKey.FromID(input.id))
            : await this.md.GetEntityObject<mjBizAppsSonarScoreBandEntity>(SCORE_BAND);
        if (!input.id) band.NewRecord();
        band.BandSetID = input.bandSetID;
        band.Label = input.label;
        band.MinScore = input.minScore;
        band.MaxScore = input.maxScore;
        band.Severity = input.severity;
        band.ColorHex = input.colorHex;
        band.IsTerminal = input.isTerminal;
        return (await band.Save()) ? band : null;
    }

    /** Update one band's label + score range — for in-context (popover) editing. Touches only
     *  those fields, leaving color/severity/terminal intact. */
    public async updateBand(bandId: string, label: string, minScore: number, maxScore: number): Promise<boolean> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const band = await this.md.GetEntityObject<mjBizAppsSonarScoreBandEntity>(SCORE_BAND, CompositeKey.FromID(bandId));
        if (!band?.IsSaved) return false;
        band.Label = label;
        band.MinScore = minScore;
        band.MaxScore = maxScore;
        return band.Save();
    }

    /** Delete one band. */
    public async deleteBand(id: string): Promise<boolean> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const band = await this.md.GetEntityObject<mjBizAppsSonarScoreBandEntity>(SCORE_BAND, CompositeKey.FromID(id));
        return band?.IsSaved ? band.Delete() : false;
    }
}
