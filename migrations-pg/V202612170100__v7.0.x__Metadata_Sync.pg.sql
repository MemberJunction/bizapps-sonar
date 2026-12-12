-- @mj-pg-provenance: split-bake v1 source=V202612170100__v7.0.x__Metadata_Sync.sql source-sha256=8b72aa83f3ad2e8c780b7fa9fdd4bf4c6f55b2d7ec140d0d76ba3740b3e01abd mode=baked
-- =============================================================================================
-- BizApps Sonar v7.0.x -- Metadata_Sync (MJ 6.3 / v7.0.0 release, PostgreSQL)
-- =============================================================================================
-- Ships all substantive metadata/ changes since v0.7.0 not already written by V202612081500:
--   1. Application 'Sonar' (DefaultForNewUser=FALSE, DefaultSequence=590) +
--      Components 'SonarActiveAlertsWidget' and 'SonarSignalHealthWidget'.
--   2. Disable schema application '__mj_BizAppsSonar' (case-insensitive).
--   3. Entity SaveReturnMode = 'datestamps_only' & TrackRecordChanges = FALSE for
--      'MJ_BizApps_Sonar: Score Histories', 'MJ_BizApps_Sonar: Score Factor Contributions',
--      and 'MJ_BizApps_Sonar: Score Model Audit Events'.
--   4. EntityField polymorphic FK EntityIDFieldName = 'AnchorEntityID' on
--      'MJ_BizApps_Sonar: Score Histories.AnchorRecordID' and 'MJ_BizApps_Sonar: Scores.AnchorRecordID'.
--   5. Chief of Staff AI Skill 'Sonar', AIAgentSkill link to Chief of Staff, and 10 AISkillAction links.
--
-- Note: EntityAccessPolicy, RowLevelSecurityFilter (SQL Server + PostgreSQL PlatformVariants),
-- triggers, and UI-role EntityPermission.ReadRLSFilterID bindings are already shipped in
-- V202612081500__v0.9.x__RecordAccess_RLS.pg.sql.
--
-- All statements are idempotent and safe to re-run.
-- =============================================================================================

-- 1. Update Application 'Sonar' defaults
UPDATE "${mjSchema}"."Application"
SET "DefaultForNewUser" = FALSE,
    "DefaultSequence" = 590
WHERE "ID" = '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285';

-- Upsert Component 'SonarActiveAlertsWidget'
INSERT INTO "${mjSchema}"."Component" (
    "ID", "ApplicationID", "Name", "Namespace", "Version", "Title", "Description",
    "Type", "Status", "ApprovalStatus", "ExecutionMode", "DriverClass", "Icon",
    "Category", "SupportedSurfaces", "Specification"
) VALUES (
    '6B0FF209-34ED-4306-BE29-7723A1E062FF', '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285', 'SonarActiveAlertsWidget', 'Sonar/Widgets', '1.0.0', 'Active Alerts', 'Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.',
    'Widget', 'Published', 'Approved', 'Compiled', 'SonarActiveAlertsWidget', 'fa-solid fa-bell',
    'Alerts & Monitoring', 'home,dashboard,desktop-widget', '{"name":"SonarActiveAlertsWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Active Alerts","description":"Unhandled worsening score band transitions and critical threshold alerts across Sonar scoring models.","type":"widget","driverClass":"SonarActiveAlertsWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","desktop-widget"]}'
) ON CONFLICT ("ID") DO UPDATE SET
    "ApplicationID" = EXCLUDED."ApplicationID",
    "Name" = EXCLUDED."Name",
    "Namespace" = EXCLUDED."Namespace",
    "Version" = EXCLUDED."Version",
    "Title" = EXCLUDED."Title",
    "Description" = EXCLUDED."Description",
    "Type" = EXCLUDED."Type",
    "Status" = EXCLUDED."Status",
    "ApprovalStatus" = EXCLUDED."ApprovalStatus",
    "ExecutionMode" = EXCLUDED."ExecutionMode",
    "DriverClass" = EXCLUDED."DriverClass",
    "Icon" = EXCLUDED."Icon",
    "Category" = EXCLUDED."Category",
    "SupportedSurfaces" = EXCLUDED."SupportedSurfaces",
    "Specification" = EXCLUDED."Specification";

-- Upsert Component 'SonarSignalHealthWidget'
INSERT INTO "${mjSchema}"."Component" (
    "ID", "ApplicationID", "Name", "Namespace", "Version", "Title", "Description",
    "Type", "Status", "ApprovalStatus", "ExecutionMode", "DriverClass", "Icon",
    "Category", "SupportedSurfaces", "Specification"
) VALUES (
    '4CAA1889-FC90-4C67-8049-2C72AF05FE20', '4F9477FB-BC8B-4CA9-A4FE-C0FB45496285', 'SonarSignalHealthWidget', 'Sonar/Widgets', '1.0.0', 'Signal Health', 'Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.',
    'Widget', 'Published', 'Approved', 'Compiled', 'SonarSignalHealthWidget', 'fa-solid fa-signal',
    'Signals & Monitoring', 'home,dashboard,mobile,tray', '{"name":"SonarSignalHealthWidget","namespace":"Sonar/Widgets","version":"1.0.0","title":"Signal Health","description":"Monitors Sonar scoring signal governance, recompute execution health, and factor data coverage.","type":"widget","driverClass":"SonarSignalHealthWidget","defaultColSpan":6,"supportedSurfaces":["home","dashboard","mobile","tray"]}'
) ON CONFLICT ("ID") DO UPDATE SET
    "ApplicationID" = EXCLUDED."ApplicationID",
    "Name" = EXCLUDED."Name",
    "Namespace" = EXCLUDED."Namespace",
    "Version" = EXCLUDED."Version",
    "Title" = EXCLUDED."Title",
    "Description" = EXCLUDED."Description",
    "Type" = EXCLUDED."Type",
    "Status" = EXCLUDED."Status",
    "ApprovalStatus" = EXCLUDED."ApprovalStatus",
    "ExecutionMode" = EXCLUDED."ExecutionMode",
    "DriverClass" = EXCLUDED."DriverClass",
    "Icon" = EXCLUDED."Icon",
    "Category" = EXCLUDED."Category",
    "SupportedSurfaces" = EXCLUDED."SupportedSurfaces",
    "Specification" = EXCLUDED."Specification";

-- 2. Disable schema application '__mj_BizAppsSonar' (case-insensitive)
UPDATE "${mjSchema}"."Application"
SET "Status" = 'Disabled',
    "DefaultForNewUser" = FALSE
WHERE lower("Name") = '__mj_bizappssonar';

-- 3. Configure SaveReturnMode = 'datestamps_only' & TrackRecordChanges = FALSE on append-only entities
UPDATE "${mjSchema}"."Entity"
SET "TrackRecordChanges" = FALSE,
    "Configuration" = CASE
        WHEN NULLIF(btrim("Configuration"), '') IS NULL THEN '{"SaveReturnMode":"datestamps_only"}'
        ELSE ("Configuration"::jsonb || '{"SaveReturnMode":"datestamps_only"}'::jsonb)::text
    END
WHERE "Name" IN (
    'MJ_BizApps_Sonar: Score Histories',
    'MJ_BizApps_Sonar: Score Factor Contributions',
    'MJ_BizApps_Sonar: Score Model Audit Events'
);

-- 4. Configure polymorphic FK EntityIDFieldName = 'AnchorEntityID' on AnchorRecordID fields
UPDATE "${mjSchema}"."EntityField" ef
SET "EntityIDFieldName" = 'AnchorEntityID'
FROM "${mjSchema}"."Entity" e
WHERE e."ID" = ef."EntityID"
  AND e."Name" IN (
    'MJ_BizApps_Sonar: Score Histories',
    'MJ_BizApps_Sonar: Scores'
)
  AND ef."Name" = 'AnchorRecordID';

-- 5. Upsert Chief of Staff AI Skill 'Sonar', AIAgentSkill link, and 10 AISkillAction links
DO $mj$
DECLARE
    v_system_user_id UUID;
    v_cos_agent_id UUID;
    v_action_id UUID;
    v_instructions TEXT := '# BizApps Sonar Skill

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
BEGIN
    SELECT "ID" INTO v_system_user_id FROM "${mjSchema}"."User" WHERE "Name" = 'System' LIMIT 1;
    IF v_system_user_id IS NOT NULL THEN
        INSERT INTO "${mjSchema}"."AISkill" (
            "ID", "Name", "Description", "Instructions", "Status", "ActivationMode", "Category", "IconClass", "CreatedByUserID"
        ) VALUES (
            'E19FF778-F00A-493B-96A1-BF7899295FFD', 'Sonar', 'Query engagement and health scores, score band transitions, factor contributions, and scoring models; preview models, inspect populations, and trigger recomputes. Installed by the BizApps Sonar app.', v_instructions,
            'Active', 'Auto', 'Analytics', 'fa-solid fa-wave-square', v_system_user_id
        ) ON CONFLICT ("ID") DO UPDATE SET
            "Name" = EXCLUDED."Name",
            "Description" = EXCLUDED."Description",
            "Instructions" = EXCLUDED."Instructions",
            "Status" = EXCLUDED."Status",
            "ActivationMode" = EXCLUDED."ActivationMode",
            "Category" = EXCLUDED."Category",
            "IconClass" = EXCLUDED."IconClass";

        SELECT "ID" INTO v_cos_agent_id FROM "${mjSchema}"."AIAgent" WHERE "Name" = 'Chief of Staff' LIMIT 1;
        IF v_cos_agent_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AIAgentSkill" WHERE "ID" = '7FFE2242-D04E-4D68-AF43-40E5D759E7C7' OR ("AgentID" = v_cos_agent_id AND "SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD')) THEN
                UPDATE "${mjSchema}"."AIAgentSkill"
                SET "Status" = 'Active'
                WHERE "ID" = '7FFE2242-D04E-4D68-AF43-40E5D759E7C7' OR ("AgentID" = v_cos_agent_id AND "SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD');
            ELSE
                INSERT INTO "${mjSchema}"."AIAgentSkill" ("ID", "AgentID", "SkillID", "Status")
                VALUES ('7FFE2242-D04E-4D68-AF43-40E5D759E7C7', v_cos_agent_id, 'E19FF778-F00A-493B-96A1-BF7899295FFD', 'Active');
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Find Models' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = 'D43CF731-AEB7-4F85-AC99-CD7DE338F450' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = 'D43CF731-AEB7-4F85-AC99-CD7DE338F450' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('D43CF731-AEB7-4F85-AC99-CD7DE338F450', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Describe Model' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = 'D2AF0B71-9D39-459B-84D4-68EAE8B96596' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = 'D2AF0B71-9D39-459B-84D4-68EAE8B96596' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('D2AF0B71-9D39-459B-84D4-68EAE8B96596', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Count Population' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '6336125B-602A-42B9-BEC9-1518DC749309' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '6336125B-602A-42B9-BEC9-1518DC749309' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('6336125B-602A-42B9-BEC9-1518DC749309', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Preview Model' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '28EC417A-5722-41C6-A1C4-FAD411F51EFF' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '28EC417A-5722-41C6-A1C4-FAD411F51EFF' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('28EC417A-5722-41C6-A1C4-FAD411F51EFF', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Recompute Model' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '8E10E878-7413-4D29-90CB-6B48DC194B6C' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '8E10E878-7413-4D29-90CB-6B48DC194B6C' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('8E10E878-7413-4D29-90CB-6B48DC194B6C', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Find Entities' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = 'A0C76541-846A-4675-A7F1-F99ECD22D708' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = 'A0C76541-846A-4675-A7F1-F99ECD22D708' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('A0C76541-846A-4675-A7F1-F99ECD22D708', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: List Related Entities' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '0DEE348B-88B9-4FA5-B450-2E618C4D082C' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '0DEE348B-88B9-4FA5-B450-2E618C4D082C' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('0DEE348B-88B9-4FA5-B450-2E618C4D082C', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Sonar: Run Authoring Agent' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '80270AE5-A8F8-4466-B58C-37E5695AA0D8' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '80270AE5-A8F8-4466-B58C-37E5695AA0D8' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('80270AE5-A8F8-4466-B58C-37E5695AA0D8', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Get Records' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('50A19C12-3D5E-4B7A-9E12-8C4D6E7F9011', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;

        SELECT "ID" INTO v_action_id FROM "${mjSchema}"."Action" WHERE "Name" = 'Get Record' LIMIT 1;
        IF v_action_id IS NOT NULL THEN
            IF EXISTS (SELECT 1 FROM "${mjSchema}"."AISkillAction" WHERE "ID" = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id)) THEN
                UPDATE "${mjSchema}"."AISkillAction" SET "Role" = 'Tool', "ExposeToModel" = TRUE
                WHERE "ID" = '50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012' OR ("SkillID" = 'E19FF778-F00A-493B-96A1-BF7899295FFD' AND "ActionID" = v_action_id);
            ELSE
                INSERT INTO "${mjSchema}"."AISkillAction" ("ID", "SkillID", "ActionID", "Role", "ExposeToModel")
                VALUES ('50A19C12-3D5E-4B7A-9E12-8C4D6E7F9012', 'E19FF778-F00A-493B-96A1-BF7899295FFD', v_action_id, 'Tool', TRUE);
            END IF;
        END IF;
    END IF;
END $mj$;
