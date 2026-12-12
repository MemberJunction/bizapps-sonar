-- =============================================================================================
-- BizApps Sonar v7.0.x -- Metadata_Sync (MJ 6.3 / v7.0.0 release)
-- =============================================================================================
-- Ships all substantive metadata/ changes since v0.7.0 not already written by V202612081500:
--   1. Application 'Sonar' (DefaultForNewUser=0, DefaultSequence=590) +
--      Components 'SonarActiveAlertsWidget' and 'SonarSignalHealthWidget'.
--   2. Disable schema application '__mj_BizAppsSonar'.
--   3. Entity SaveReturnMode = 'datestamps_only' & TrackRecordChanges = 0 for
--      'MJ_BizApps_Sonar: Score Histories', 'MJ_BizApps_Sonar: Score Factor Contributions',
--      and 'MJ_BizApps_Sonar: Score Model Audit Events'.
--   4. EntityField polymorphic FK EntityIDFieldName = 'AnchorEntityID' on
--      'MJ_BizApps_Sonar: Score Histories.AnchorRecordID' and 'MJ_BizApps_Sonar: Scores.AnchorRecordID'.
--   5. Chief of Staff AI Skill 'Sonar', AIAgentSkill link to Chief of Staff, and 10 AISkillAction links.
--
-- Note: EntityAccessPolicy, RowLevelSecurityFilter (SQL Server + PostgreSQL PlatformVariants),
-- triggers, and UI-role EntityPermission.ReadRLSFilterID bindings are already shipped in
-- V202612081500__v0.9.x__RecordAccess_RLS.sql.
--
-- All statements are idempotent and safe to re-run.
-- =============================================================================================

-- 1. Update Application 'Sonar' defaults
UPDATE [${mjSchema}].[Application]
SET [DefaultForNewUser] = 0,
    [DefaultSequence] = 590
WHERE [ID] = '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285';
GO

-- Upsert Component 'SonarActiveAlertsWidget'
IF EXISTS (SELECT 1 FROM [${mjSchema}].[Component] WHERE [ID] = '6B0FF209-34ED-4306-BE29-7723A1E062FF')
BEGIN
    UPDATE [${mjSchema}].[Component]
    SET [ApplicationID] = '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285',
        [Name] = N'SonarActiveAlertsWidget',
        [Namespace] = N'Sonar/Widgets',
        [Version] = N'1.0.0',
        [Title] = N'Active Alerts',
        [Description] = N'Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.',
        [Type] = N'Widget',
        [Status] = N'Published',
        [ApprovalStatus] = N'Approved',
        [ExecutionMode] = N'Compiled',
        [DriverClass] = N'SonarActiveAlertsWidget',
        [Icon] = N'fa-solid fa-bell',
        [Category] = N'Alerts & Monitoring',
        [SupportedSurfaces] = N'home,dashboard,desktop-widget',
        [Specification] = N'{"name":"SonarActiveAlertsWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Active Alerts","description":"Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.","type":"widget","driverClass":"SonarActiveAlertsWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","desktop-widget"]}'
    WHERE [ID] = '6B0FF209-34ED-4306-BE29-7723A1E062FF';
END
ELSE
BEGIN
    INSERT INTO [${mjSchema}].[Component] (
        [ID], [ApplicationID], [Name], [Namespace], [Version], [Title], [Description],
        [Type], [Status], [ApprovalStatus], [ExecutionMode], [DriverClass], [Icon],
        [Category], [SupportedSurfaces], [Specification]
    ) VALUES (
        '6B0FF209-34ED-4306-BE29-7723A1E062FF', '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285', N'SonarActiveAlertsWidget', N'Sonar/Widgets', N'1.0.0', N'Active Alerts', N'Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.',
        N'Widget', N'Published', N'Approved', N'Compiled', N'SonarActiveAlertsWidget', N'fa-solid fa-bell',
        N'Alerts & Monitoring', N'home,dashboard,desktop-widget', N'{"name":"SonarActiveAlertsWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Active Alerts","description":"Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.","type":"widget","driverClass":"SonarActiveAlertsWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","desktop-widget"]}'
    );
END
GO

-- Upsert Component 'SonarSignalHealthWidget'
IF EXISTS (SELECT 1 FROM [${mjSchema}].[Component] WHERE [ID] = '4CAA1889-FC90-4C67-8049-2C72AF05FE20')
BEGIN
    UPDATE [${mjSchema}].[Component]
    SET [ApplicationID] = '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285',
        [Name] = N'SonarSignalHealthWidget',
        [Namespace] = N'Sonar/Widgets',
        [Version] = N'1.0.0',
        [Title] = N'Signal Health',
        [Description] = N'Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.',
        [Type] = N'Widget',
        [Status] = N'Published',
        [ApprovalStatus] = N'Approved',
        [ExecutionMode] = N'Compiled',
        [DriverClass] = N'SonarSignalHealthWidget',
        [Icon] = N'fa-solid fa-signal',
        [Category] = N'Signals & Monitoring',
        [SupportedSurfaces] = N'home,dashboard,mobile,tray',
        [Specification] = N'{"name":"SonarSignalHealthWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Signal Health","description":"Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.","type":"widget","driverClass":"SonarSignalHealthWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","mobile","tray"]}'
    WHERE [ID] = '4CAA1889-FC90-4C67-8049-2C72AF05FE20';
END
ELSE
BEGIN
    INSERT INTO [${mjSchema}].[Component] (
        [ID], [ApplicationID], [Name], [Namespace], [Version], [Title], [Description],
        [Type], [Status], [ApprovalStatus], [ExecutionMode], [DriverClass], [Icon],
        [Category], [SupportedSurfaces], [Specification]
    ) VALUES (
        '4CAA1889-FC90-4C67-8049-2C72AF05FE20', '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285', N'SonarSignalHealthWidget', N'Sonar/Widgets', N'1.0.0', N'Signal Health', N'Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.',
        N'Widget', N'Published', N'Approved', N'Compiled', N'SonarSignalHealthWidget', N'fa-solid fa-signal',
        N'Signals & Monitoring', N'home,dashboard,mobile,tray', N'{"name":"SonarSignalHealthWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Signal Health","description":"Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.","type":"widget","driverClass":"SonarSignalHealthWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","mobile","tray"]}'
    );
END
GO

-- 2. Disable schema application '__mj_BizAppsSonar'
UPDATE [${mjSchema}].[Application]
SET [Status] = N'Disabled',
    [DefaultForNewUser] = 0
WHERE [Name] = N'__mj_BizAppsSonar';
GO

-- 3. Configure SaveReturnMode = 'datestamps_only' & TrackRecordChanges = 0 on append-only entities
UPDATE [${mjSchema}].[Entity]
SET [TrackRecordChanges] = 0,
    [Configuration] = JSON_MODIFY(COALESCE(NULLIF(LTRIM(RTRIM([Configuration])), N''), N'{}'), '$.SaveReturnMode', N'datestamps_only')
WHERE [Name] IN (
    N'MJ_BizApps_Sonar: Score Histories',
    N'MJ_BizApps_Sonar: Score Factor Contributions',
    N'MJ_BizApps_Sonar: Score Model Audit Events'
);
GO

-- 4. Configure polymorphic FK EntityIDFieldName = 'AnchorEntityID' on AnchorRecordID fields
UPDATE ef
SET ef.[EntityIDFieldName] = N'AnchorEntityID'
FROM [${mjSchema}].[EntityField] ef
INNER JOIN [${mjSchema}].[Entity] e ON e.[ID] = ef.[EntityID]
WHERE e.[Name] IN (
    N'MJ_BizApps_Sonar: Score Histories',
    N'MJ_BizApps_Sonar: Scores'
)
  AND ef.[Name] = N'AnchorRecordID';
GO

-- 5. Upsert Chief of Staff AI Skill 'Sonar', AIAgentSkill link, and 10 AISkillAction links
DECLARE @SystemUserID UNIQUEIDENTIFIER = (SELECT TOP 1 [ID] FROM [${mjSchema}].[User] WHERE [Name] = N'System');
IF @SystemUserID IS NOT NULL
BEGIN
    DECLARE @SkillInstructions NVARCHAR(MAX) = N'# BizApps Sonar Skill

The **BizApps Sonar** Open App (`__mj_BizAppsSonar`) is installed in this MemberJunction environment. Sonar is a configurable engagement and health scoring engine over any MemberJunction anchor entity. Use this skill whenever the user asks about engagement/health scores, score drops or band transitions, why a specific member/account scored a certain way, scoring model definitions, population coverage, recompute run health, or drafting new scoring models.

## 1. Access Control & RLS

- **Never run raw SQL.** Always read Sonar entities via `RunView` (passing the calling user''s `ContextUser`) or invoke the typed `Sonar: *` actions bound to this skill.
- **Row-Level Security (RLS) enforces caller visibility.** Every `RunView` and `Sonar: *` action runs under the calling user''s `ContextUser`, scoping `Score Models`, `Scores`, `Score Histories`, `Score Band Transitions`, and underlying anchor entities to what that user is permitted to see. Never extrapolate or report scores outside the rows returned for the caller.
- **Confirm before mutations or heavy runs.** Ask the user before triggering a full `Sonar: Recompute Model` or delegating model authoring changes via `Sonar: Run Authoring Agent`. Read-only checks (`Sonar: Find Models`, `Sonar: Describe Model`, `Sonar: Count Population`, `Sonar: Preview Model`) are safe to run directly.

## 2. Core Entities & Meanings

### Model Configuration
- **`MJ_BizApps_Sonar: Score Models`**: Top-level scoring definitions anchored to any MJ entity (`AnchorEntityID`, `AnchorEntity`).
  - Key fields: `Name`, `Slug`, `Description`, `Status` (`''Draft'' | ''Active'' | ''Paused'' | ''Archived''`), `CurrentVersionID`, `ScoreScaleMin`, `ScoreScaleMax`, `CombineStrategy` (`''WeightedAvg'' | ''WeightedSum'' | ''ZScoreComposite'' | ''Banded'' | ''ExpressionDriven''`), `BandSetID`, `PopulationFilter`, `RecomputeMode` (`''OnDemand'' | ''Scheduled'' | ''EventDriven'' | ''Hybrid''`), `TrendWindowDays`, `OwnerUserID`, `IsCalibrated`.
- **`MJ_BizApps_Sonar: Score Model Versions`**: Immutable published snapshots (`ScoreModelID`, `VersionNumber`, `VersionLabel`, `ConfigSnapshotJSON`, `ChangeSummary`, `PublishedByUserID`, `PublishedAt`, `IsCurrent`).
- **`MJ_BizApps_Sonar: Factors`**: Reusable or model-specific scoring signals (`ScoreModelID`, `AnchorEntityID`, `FactorType`: `''Declarative'' | ''ActionBacked'' | ''DerivedFromScore'' | ''Constant''`, `Aggregation`: `''Count'' | ''Sum'' | ''Avg'' | ''Min'' | ''Max'' | ''Exists'' | ''DistinctCount'' | ''Recency'' | ''RatePerPeriod'' | ''TrendSlope''`, `AggregateFieldName`, `TimeWindowID`, `NormalizationMethod`, `HigherIsBetter`, `PromotionState`: `''Draft'' | ''InReview'' | ''Approved'' | ''Deprecated''`).
- **`MJ_BizApps_Sonar: Model Factors`**: Joins a factor into a model with `Weight`, `WeightMode` (`''Additive'' | ''Multiplier'' | ''Bonus'' | ''Penalty'' | ''Gate''`), `MissingDataPolicy` (`''ModelDefault'' | ''Zero'' | ''Exclude'' | ''NeutralMidpoint''`), `IsRequired`, `DisplayLabel`, `DisplayOrder`.
- **`MJ_BizApps_Sonar: Model Related Entities`**: Data sources linked from the anchor entity (`ScoreModelID`, `RelatedEntityID`, `Alias`, `RelationshipPath`, `JoinType`).
- **`MJ_BizApps_Sonar: Score Band Sets`** & **`MJ_BizApps_Sonar: Score Bands`**: Named score ranges (`Label`, `MinScore`, `MaxScore`, `Severity`, `ColorHex`, `IsTerminal`, e.g., Healthy / At Risk / Critical).
- **`MJ_BizApps_Sonar: Time Windows`**: Reusable lookback windows (`WindowType`: `''Rolling'' | ''Calendar'' | ''RenewalRelative'' | ''SinceEvent'' | ''AllTime''`, `LengthDays`, `LengthMonths`).

### Computed Scores, Explainability & Operations
- **`MJ_BizApps_Sonar: Scores`**: Current score per anchor record per model.
  - Key fields: `ScoreModelID`, `ScoreModelVersionID`, `AnchorEntityID`, `AnchorRecordID`, `RawScore`, `NormalizedScore`, `BandID`, `PreviousNormalizedScore`, `PreviousBandID`, `Delta`, `TrendDirection` (`''Up'' | ''Flat'' | ''Down''`), `TrendSlope`, `Confidence`, `DataCompleteness`, `ComputedAt`, `NextRecomputeAt`, `IsStale`, `ExplanationSummary`.
- **`MJ_BizApps_Sonar: Score Factor Contributions`**: Per-factor explainability breakdown for each score (`ScoreID`, `ModelFactorID`, `FactorID`, `RawValue`, `NormalizedValue`, `WeightedContribution`, `PercentOfTotal`, `ContributionDelta`, `HadData`, `MissingDataApplied`, `DetailJSON`).
- **`MJ_BizApps_Sonar: Score Histories`**: Historical time-series snapshots (`ScoreModelID`, `AnchorRecordID`, `NormalizedScore`, `BandID`, `AsOfDate`, `ComputedAt`, `ContributionsJSON`).
- **`MJ_BizApps_Sonar: Score Band Transitions`**: Band changes requiring attention (`ScoreModelID`, `AnchorRecordID`, `FromBandID`, `ToBandID`, `Direction`: `''Improving'' | ''Worsening''`, `OccurredAt`, `RecomputeRunID`, `Handled`).
- **`MJ_BizApps_Sonar: Score Recompute Runs`**: Operational run log (`ScoreModelID`, `TriggerType`: `''Manual'' | ''Scheduled'' | ''Event'' | ''Backfill''`, `Scope`: `''FullPopulation'' | ''Incremental'' | ''SingleRecord''`, `Status`: `''Running'' | ''Succeeded'' | ''PartialSuccess'' | ''Failed''`, `RecordsScored`, `RecordsChanged`, `BandTransitions`, `DurationMs`, `ErrorsJSON`).
- **`MJ_BizApps_Sonar: Score Model Audit Events`**: Configuration change audit trail (`ScoreModelID`, `EntityChanged`, `ChangeType`, `ChangedByUserID`, `ChangedAt`).

## 3. Typed Action Playbook

1. **Discover and inspect models**: Call `Sonar: Find Models` (optional `NameQuery`) to locate models by partial name, then `Sonar: Describe Model` (`ModelID` or `Name`) to inspect its anchor entity, sources, factors, weights, missing-data policies, and band set.
2. **Check population coverage & dry-run preview**: Call `Sonar: Count Population` (`ModelID`) to see how many anchor records are in scope, or `Sonar: Preview Model` (`ModelID`) to compute a non-persisted band distribution and sample breakdown.
3. **Run recompute**: After user confirmation, call `Sonar: Recompute Model` to refresh persisted `Scores` and record a `Score Recompute Runs` entry.
4. **Explore schema or author new models**: Use `Sonar: Find Entities` and `Sonar: List Related Entities` to discover candidate anchor/signal tables, or delegate natural-language model drafting to `Sonar: Run Authoring Agent`.

## 4. Common Chief of Staff Workflows

- **"Who dropped a risk/engagement band recently?"** Query `MJ_BizApps_Sonar: Score Band Transitions` via `RunView` filtered by `Direction = ''Worsening'' AND Handled = 0` ordered by `OccurredAt DESC`, then pull the matching `Scores` (`NormalizedScore`, `Delta`, `ExplanationSummary`) and `Score Factor Contributions`.
- **"Why did record X''s score change?"** Read the record''s `MJ_BizApps_Sonar: Scores` row and its `MJ_BizApps_Sonar: Score Factor Contributions` ordered by `ABS(ContributionDelta)` / `WeightedContribution`, highlighting factors with `MissingDataApplied = 1` or the largest negative `ContributionDelta`.
- **"Are any scoring models stale or failing recompute?"** Query `MJ_BizApps_Sonar: Score Models` (`Status = ''Active''`) and `MJ_BizApps_Sonar: Score Recompute Runs` (`Status IN (''Failed'', ''PartialSuccess'')` ordered by `StartedAt DESC`), plus check `Scores` with `IsStale = 1`.';

    IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkill] WHERE [ID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD')
    BEGIN
        UPDATE [${mjSchema}].[AISkill]
        SET [Name] = N'Sonar',
            [Description] = N'Query engagement and health scores, score band transitions, factor contributions, and scoring models; preview models, inspect populations, and trigger recomputes. Installed by the BizApps Sonar app.',
            [Instructions] = @SkillInstructions,
            [Status] = N'Active',
            [ActivationMode] = N'Auto',
            [Category] = N'Analytics',
            [IconClass] = N'fa-solid fa-wave-square'
        WHERE [ID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD';
    END
    ELSE
    BEGIN
        INSERT INTO [${mjSchema}].[AISkill] (
            [ID], [Name], [Description], [Instructions], [Status], [ActivationMode], [Category], [IconClass], [CreatedByUserID]
        ) VALUES (
            'E19FF778-F00A-493B-96A1-BF7899295FFD', N'Sonar', N'Query engagement and health scores, score band transitions, factor contributions, and scoring models; preview models, inspect populations, and trigger recomputes. Installed by the BizApps Sonar app.', @SkillInstructions,
            N'Active', N'Auto', N'Analytics', N'fa-solid fa-wave-square', @SystemUserID
        );
    END

    DECLARE @CosAgentID UNIQUEIDENTIFIER = (SELECT TOP 1 [ID] FROM [${mjSchema}].[AIAgent] WHERE [Name] = N'Chief of Staff');
    IF @CosAgentID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AIAgentSkill] WHERE [ID] = '7FFE2242-D04E-4D68-AF43-40E5D759E7C7' OR ([AgentID] = @CosAgentID AND [SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD'))
            UPDATE [${mjSchema}].[AIAgentSkill]
            SET [Status] = N'Active'
            WHERE [ID] = '7FFE2242-D04E-4D68-AF43-40E5D759E7C7' OR ([AgentID] = @CosAgentID AND [SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD');
        ELSE
            INSERT INTO [${mjSchema}].[AIAgentSkill] ([ID], [AgentID], [SkillID], [Status])
            VALUES ('7FFE2242-D04E-4D68-AF43-40E5D759E7C7', @CosAgentID, 'E19FF778-F00A-493B-96A1-BF7899295FFD', N'Active');
    END

    DECLARE @SkillActionID UNIQUEIDENTIFIER;

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Find Models');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = 'D43CF731-AEB7-4F85-AC99-CD7DE338F450' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = 'D43CF731-AEB7-4F85-AC99-CD7DE338F450' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('D43CF731-AEB7-4F85-AC99-CD7DE338F450', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Describe Model');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = 'D2AF0B71-9D39-459B-84D4-68EAE8B96596' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = 'D2AF0B71-9D39-459B-84D4-68EAE8B96596' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('D2AF0B71-9D39-459B-84D4-68EAE8B96596', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Count Population');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '6336125B-602A-42B9-BEC9-1518DC749309' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '6336125B-602A-42B9-BEC9-1518DC749309' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('6336125B-602A-42B9-BEC9-1518DC749309', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Preview Model');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '28EC417A-5722-41C6-A1C4-FAD411F51EFF' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '28EC417A-5722-41C6-A1C4-FAD411F51EFF' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('28EC417A-5722-41C6-A1C4-FAD411F51EFF', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Recompute Model');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '8E10E878-7413-4D29-90CB-6B48DC194B6C' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '8E10E878-7413-4D29-90CB-6B48DC194B6C' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('8E10E878-7413-4D29-90CB-6B48DC194B6C', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Find Entities');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = 'A0C76541-846A-4675-A7F1-F99ECD22D708' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = 'A0C76541-846A-4675-A7F1-F99ECD22D708' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('A0C76541-846A-4675-A7F1-F99ECD22D708', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: List Related Entities');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '0DEE348B-88B9-4FA5-B450-2E618C4D082C' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '0DEE348B-88B9-4FA5-B450-2E618C4D082C' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('0DEE348B-88B9-4FA5-B450-2E618C4D082C', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Sonar: Run Authoring Agent');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '80270AE5-A8F8-4466-B58C-37E5695AA0D8' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '80270AE5-A8F8-4466-B58C-37E5695AA0D8' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('80270AE5-A8F8-4466-B58C-37E5695AA0D8', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Get Records');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END

    SET @SkillActionID = (SELECT TOP 1 [ID] FROM [${mjSchema}].[Action] WHERE [Name] = N'Get Record');
    IF @SkillActionID IS NOT NULL
    BEGIN
        IF EXISTS (SELECT 1 FROM [${mjSchema}].[AISkillAction] WHERE [ID] = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID))
            UPDATE [${mjSchema}].[AISkillAction] SET [Role] = N'Tool', [ExposeToModel] = 1
            WHERE [ID] = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012' OR ([SkillID] = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND [ActionID] = @SkillActionID);
        ELSE
            INSERT INTO [${mjSchema}].[AISkillAction] ([ID], [SkillID], [ActionID], [Role], [ExposeToModel])
            VALUES ('50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012', 'E19FF778-F00A-493B-96A1-BF7899295FFD', @SkillActionID, N'Tool', 1);
    END
END
GO
