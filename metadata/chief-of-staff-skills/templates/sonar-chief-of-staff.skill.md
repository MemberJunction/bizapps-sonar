# BizApps Sonar Skill

The **BizApps Sonar** Open App (`__mj_BizAppsSonar`) is installed in this MemberJunction environment. Sonar is a configurable engagement and health scoring engine over any MemberJunction anchor entity. Use this skill whenever the user asks about engagement/health scores, score drops or band transitions, why a specific member/account scored a certain way, scoring model definitions, population coverage, recompute run health, or drafting new scoring models.

## 1. Access Control & RLS

- **Never run raw SQL.** Always read Sonar entities via `RunView` (passing the calling user's `ContextUser`) or invoke the typed `Sonar: *` actions bound to this skill.
- **Row-Level Security (RLS) enforces caller visibility.** Every `RunView` and `Sonar: *` action runs under the calling user's `ContextUser`, scoping `Score Models`, `Scores`, `Score Histories`, `Score Band Transitions`, and underlying anchor entities to what that user is permitted to see. Never extrapolate or report scores outside the rows returned for the caller.
- **Confirm before mutations or heavy runs.** Ask the user before triggering a full `Sonar: Recompute Model` or delegating model authoring changes via `Sonar: Run Authoring Agent`. Read-only checks (`Sonar: Find Models`, `Sonar: Describe Model`, `Sonar: Count Population`, `Sonar: Preview Model`) are safe to run directly.

## 2. Core Entities & Meanings

### Model Configuration
- **`MJ_BizApps_Sonar: Score Models`**: Top-level scoring definitions anchored to any MJ entity (`AnchorEntityID`, `AnchorEntity`).
  - Key fields: `Name`, `Slug`, `Description`, `Status` (`'Draft' | 'Active' | 'Paused' | 'Archived'`), `CurrentVersionID`, `ScoreScaleMin`, `ScoreScaleMax`, `CombineStrategy` (`'WeightedAvg' | 'WeightedSum' | 'ZScoreComposite' | 'Banded' | 'ExpressionDriven'`), `BandSetID`, `PopulationFilter`, `RecomputeMode` (`'OnDemand' | 'Scheduled' | 'EventDriven' | 'Hybrid'`), `TrendWindowDays`, `OwnerUserID`, `IsCalibrated`.
- **`MJ_BizApps_Sonar: Score Model Versions`**: Immutable published snapshots (`ScoreModelID`, `VersionNumber`, `VersionLabel`, `ConfigSnapshotJSON`, `ChangeSummary`, `PublishedByUserID`, `PublishedAt`, `IsCurrent`).
- **`MJ_BizApps_Sonar: Factors`**: Reusable or model-specific scoring signals (`ScoreModelID`, `AnchorEntityID`, `FactorType`: `'Declarative' | 'ActionBacked' | 'DerivedFromScore' | 'Constant'`, `Aggregation`: `'Count' | 'Sum' | 'Avg' | 'Min' | 'Max' | 'Exists' | 'DistinctCount' | 'Recency' | 'RatePerPeriod' | 'TrendSlope'`, `AggregateFieldName`, `TimeWindowID`, `NormalizationMethod`, `HigherIsBetter`, `PromotionState`: `'Draft' | 'InReview' | 'Approved' | 'Deprecated'`).
- **`MJ_BizApps_Sonar: Model Factors`**: Joins a factor into a model with `Weight`, `WeightMode` (`'Additive' | 'Multiplier' | 'Bonus' | 'Penalty' | 'Gate'`), `MissingDataPolicy` (`'ModelDefault' | 'Zero' | 'Exclude' | 'NeutralMidpoint'`), `IsRequired`, `DisplayLabel`, `DisplayOrder`.
- **`MJ_BizApps_Sonar: Model Related Entities`**: Data sources linked from the anchor entity (`ScoreModelID`, `RelatedEntityID`, `Alias`, `RelationshipPath`, `JoinType`).
- **`MJ_BizApps_Sonar: Score Band Sets`** & **`MJ_BizApps_Sonar: Score Bands`**: Named score ranges (`Label`, `MinScore`, `MaxScore`, `Severity`, `ColorHex`, `IsTerminal`, e.g., Healthy / At Risk / Critical).
- **`MJ_BizApps_Sonar: Time Windows`**: Reusable lookback windows (`WindowType`: `'Rolling' | 'Calendar' | 'RenewalRelative' | 'SinceEvent' | 'AllTime'`, `LengthDays`, `LengthMonths`).

### Computed Scores, Explainability & Operations
- **`MJ_BizApps_Sonar: Scores`**: Current score per anchor record per model.
  - Key fields: `ScoreModelID`, `ScoreModelVersionID`, `AnchorEntityID`, `AnchorRecordID`, `RawScore`, `NormalizedScore`, `BandID`, `PreviousNormalizedScore`, `PreviousBandID`, `Delta`, `TrendDirection` (`'Up' | 'Flat' | 'Down'`), `TrendSlope`, `Confidence`, `DataCompleteness`, `ComputedAt`, `NextRecomputeAt`, `IsStale`, `ExplanationSummary`.
- **`MJ_BizApps_Sonar: Score Factor Contributions`**: Per-factor explainability breakdown for each score (`ScoreID`, `ModelFactorID`, `FactorID`, `RawValue`, `NormalizedValue`, `WeightedContribution`, `PercentOfTotal`, `ContributionDelta`, `HadData`, `MissingDataApplied`, `DetailJSON`).
- **`MJ_BizApps_Sonar: Score Histories`**: Historical time-series snapshots (`ScoreModelID`, `AnchorRecordID`, `NormalizedScore`, `BandID`, `AsOfDate`, `ComputedAt`, `ContributionsJSON`).
- **`MJ_BizApps_Sonar: Score Band Transitions`**: Band changes requiring attention (`ScoreModelID`, `AnchorRecordID`, `FromBandID`, `ToBandID`, `Direction`: `'Improving' | 'Worsening'`, `OccurredAt`, `RecomputeRunID`, `Handled`).
- **`MJ_BizApps_Sonar: Score Recompute Runs`**: Operational run log (`ScoreModelID`, `TriggerType`: `'Manual' | 'Scheduled' | 'Event' | 'Backfill'`, `Scope`: `'FullPopulation' | 'Incremental' | 'SingleRecord'`, `Status`: `'Running' | 'Succeeded' | 'PartialSuccess' | 'Failed'`, `RecordsScored`, `RecordsChanged`, `BandTransitions`, `DurationMs`, `ErrorsJSON`).
- **`MJ_BizApps_Sonar: Score Model Audit Events`**: Configuration change audit trail (`ScoreModelID`, `EntityChanged`, `ChangeType`, `ChangedByUserID`, `ChangedAt`).

## 3. Typed Action Playbook

1. **Discover and inspect models**: Call `Sonar: Find Models` (optional `NameQuery`) to locate models by partial name, then `Sonar: Describe Model` (`ModelID` or `Name`) to inspect its anchor entity, sources, factors, weights, missing-data policies, and band set.
2. **Check population coverage & dry-run preview**: Call `Sonar: Count Population` (`ModelID`) to see how many anchor records are in scope, or `Sonar: Preview Model` (`ModelID`) to compute a non-persisted band distribution and sample breakdown.
3. **Run recompute**: After user confirmation, call `Sonar: Recompute Model` to refresh persisted `Scores` and record a `Score Recompute Runs` entry.
4. **Explore schema or author new models**: Use `Sonar: Find Entities` and `Sonar: List Related Entities` to discover candidate anchor/signal tables, or delegate natural-language model drafting to `Sonar: Run Authoring Agent`.

## 4. Common Chief of Staff Workflows

- **"Who dropped a risk/engagement band recently?"** Query `MJ_BizApps_Sonar: Score Band Transitions` via `RunView` filtered by `Direction = 'Worsening' AND Handled = 0` ordered by `OccurredAt DESC`, then pull the matching `Scores` (`NormalizedScore`, `Delta`, `ExplanationSummary`) and `Score Factor Contributions`.
- **"Why did record X's score change?"** Read the record's `MJ_BizApps_Sonar: Scores` row and its `MJ_BizApps_Sonar: Score Factor Contributions` ordered by `ABS(ContributionDelta)` / `WeightedContribution`, highlighting factors with `MissingDataApplied = 1` or the largest negative `ContributionDelta`.
- **"Are any scoring models stale or failing recompute?"** Query `MJ_BizApps_Sonar: Score Models` (`Status = 'Active'`) and `MJ_BizApps_Sonar: Score Recompute Runs` (`Status IN ('Failed', 'PartialSuccess')` ordered by `StartedAt DESC`), plus check `Scores` with `IsStale = 1`.
