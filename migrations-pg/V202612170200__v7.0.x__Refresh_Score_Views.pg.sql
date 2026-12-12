-- @mj-pg-provenance: split-bake v1 source=V202612170200__v7.0.x__Refresh_Score_Views.sql source-sha256=e36bccfdc0b87b781df34e54a129f8dea1ac35692b65385b0ee40a9ea4b13618 mode=baked
-- =============================================================================
-- BizApps Sonar v7.0.x -- Refresh vwScores & vwScoreHistories for AnchorRecordUUID [PostgreSQL]
-- =============================================================================
-- V202612081500__v0.9.x__RecordAccess_RLS.pg.sql added the stored generated
-- AnchorRecordUUID column to Score and ScoreHistory and bound RowLevelSecurityFilter
-- predicates ('UI: Accessible Scores', 'UI: Accessible Score Histories') that
-- reference "Score"."AnchorRecordUUID" and "ScoreHistory"."AnchorRecordUUID".
--
-- PostgreSQL expands `s.*` at CREATE VIEW time, so vwScores and vwScoreHistories
-- (created before AnchorRecordUUID existed) do not expose AnchorRecordUUID until
-- recreated. Appending s."AnchorRecordUUID" at the end of the column list lets
-- CREATE OR REPLACE VIEW update both views in place without dropping dependent
-- functions (e.g. spCreateScore / spUpdateScore returning SETOF vwScores) or
-- existing grants.
--
-- This migration also registers the read-only EntityField metadata rows for
-- AnchorRecordUUID on 'MJ_BizApps_Sonar: Scores' and 'MJ_BizApps_Sonar: Score Histories'
-- so GenericDatabaseProvider.Load (`SELECT *` -> `SetMany(data, false)`) recognizes
-- the column returned by vwScores and vwScoreHistories.
--
-- Idempotent and safe to run on fresh installs and all upgrade paths.
-- =============================================================================

CREATE OR REPLACE VIEW "${flyway:defaultSchema}"."vwScores" AS
SELECT
    s."ID",
    s."ScoreModelID",
    s."ScoreModelVersionID",
    s."AnchorEntityID",
    s."AnchorRecordID",
    s."AnchorRecordKeyJSON",
    s."RawScore",
    s."NormalizedScore",
    s."BandID",
    s."PreviousNormalizedScore",
    s."PreviousBandID",
    s."Delta",
    s."TrendDirection",
    s."TrendSlope",
    s."Confidence",
    s."DataCompleteness",
    s."ComputedAt",
    s."AsOfDate",
    s."NextRecomputeAt",
    s."IsStale",
    s."ExplanationSummary",
    s."__mj_CreatedAt",
    s."__mj_UpdatedAt",
    mjbizappssonarscoremodel_scoremodelid."Name" AS "ScoreModel",
    mjentity_anchorentityid."Name" AS "AnchorEntity",
    s."AnchorRecordUUID"
FROM
    "${flyway:defaultSchema}"."Score" AS s
INNER JOIN
    "${flyway:defaultSchema}"."ScoreModel" AS mjbizappssonarscoremodel_scoremodelid
  ON
    s."ScoreModelID" = mjbizappssonarscoremodel_scoremodelid."ID"
INNER JOIN
    "${mjSchema}"."Entity" AS mjentity_anchorentityid
  ON
    s."AnchorEntityID" = mjentity_anchorentityid."ID";

CREATE OR REPLACE VIEW "${flyway:defaultSchema}"."vwScoreHistories" AS
SELECT
    s."ID",
    s."ScoreModelID",
    s."ScoreModelVersionID",
    s."AnchorEntityID",
    s."AnchorRecordID",
    s."NormalizedScore",
    s."BandID",
    s."AsOfDate",
    s."ComputedAt",
    s."DataCompleteness",
    s."Confidence",
    s."ContributionsJSON",
    s."__mj_CreatedAt",
    s."__mj_UpdatedAt",
    mjbizappssonarscoremodel_scoremodelid."Name" AS "ScoreModel",
    mjentity_anchorentityid."Name" AS "AnchorEntity",
    s."AnchorRecordUUID"
FROM
    "${flyway:defaultSchema}"."ScoreHistory" AS s
INNER JOIN
    "${flyway:defaultSchema}"."ScoreModel" AS mjbizappssonarscoremodel_scoremodelid
  ON
    s."ScoreModelID" = mjbizappssonarscoremodel_scoremodelid."ID"
INNER JOIN
    "${mjSchema}"."Entity" AS mjentity_anchorentityid
  ON
    s."AnchorEntityID" = mjentity_anchorentityid."ID";

-- Register AnchorRecordUUID EntityField on MJ_BizApps_Sonar: Scores
INSERT INTO "${mjSchema}"."EntityField" (
    "ID",
    "EntityID",
    "Sequence",
    "Name",
    "DisplayName",
    "Description",
    "Type",
    "Length",
    "Precision",
    "Scale",
    "AllowsNull",
    "DefaultValue",
    "AutoIncrement",
    "AllowUpdateAPI",
    "AllowUpdateInView",
    "IsVirtual",
    "IsComputed",
    "IsNameField",
    "IncludeInUserSearchAPI",
    "IncludeRelatedEntityNameFieldInBaseView",
    "IncludeInGeneratedForm",
    "DefaultInView",
    "IsPrimaryKey",
    "IsUnique",
    "RelatedEntityDisplayType",
    "AutoUpdateDescription",
    "AutoUpdateDisplayName",
    "AutoUpdateIncludeInUserSearchAPI"
)
SELECT
    '9B4C2E7A-8D15-4F31-A6E2-1C5B8F904D3A'::uuid,
    e."ID",
    COALESCE((SELECT MAX(ef."Sequence") FROM "${mjSchema}"."EntityField" ef WHERE ef."EntityID" = e."ID"), 0) + 1,
    'AnchorRecordUUID',
    'Anchor Record UUID',
    'Persisted computed UUID extracted from AnchorRecordID for indexed RecordAccessGrant RLS lookups.',
    'uniqueidentifier',
    16,
    0,
    0,
    TRUE,
    NULL,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    'Search',
    TRUE,
    TRUE,
    TRUE
FROM "${mjSchema}"."Entity" e
WHERE e."Name" = 'MJ_BizApps_Sonar: Scores'
  AND NOT EXISTS (
      SELECT 1
      FROM "${mjSchema}"."EntityField" ef
      WHERE ef."ID" = '9B4C2E7A-8D15-4F31-A6E2-1C5B8F904D3A'::uuid
         OR (ef."EntityID" = e."ID" AND ef."Name" = 'AnchorRecordUUID')
  )
ON CONFLICT DO NOTHING;

-- Register AnchorRecordUUID EntityField on MJ_BizApps_Sonar: Score Histories
INSERT INTO "${mjSchema}"."EntityField" (
    "ID",
    "EntityID",
    "Sequence",
    "Name",
    "DisplayName",
    "Description",
    "Type",
    "Length",
    "Precision",
    "Scale",
    "AllowsNull",
    "DefaultValue",
    "AutoIncrement",
    "AllowUpdateAPI",
    "AllowUpdateInView",
    "IsVirtual",
    "IsComputed",
    "IsNameField",
    "IncludeInUserSearchAPI",
    "IncludeRelatedEntityNameFieldInBaseView",
    "IncludeInGeneratedForm",
    "DefaultInView",
    "IsPrimaryKey",
    "IsUnique",
    "RelatedEntityDisplayType",
    "AutoUpdateDescription",
    "AutoUpdateDisplayName",
    "AutoUpdateIncludeInUserSearchAPI"
)
SELECT
    '3E7A1D9C-4B28-4E62-9F14-7A2C6D815E9B'::uuid,
    e."ID",
    COALESCE((SELECT MAX(ef."Sequence") FROM "${mjSchema}"."EntityField" ef WHERE ef."EntityID" = e."ID"), 0) + 1,
    'AnchorRecordUUID',
    'Anchor Record UUID',
    'Persisted computed UUID extracted from AnchorRecordID for indexed RecordAccessGrant RLS lookups.',
    'uniqueidentifier',
    16,
    0,
    0,
    TRUE,
    NULL,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    FALSE,
    'Search',
    TRUE,
    TRUE,
    TRUE
FROM "${mjSchema}"."Entity" e
WHERE e."Name" = 'MJ_BizApps_Sonar: Score Histories'
  AND NOT EXISTS (
      SELECT 1
      FROM "${mjSchema}"."EntityField" ef
      WHERE ef."ID" = '3E7A1D9C-4B28-4E62-9F14-7A2C6D815E9B'::uuid
         OR (ef."EntityID" = e."ID" AND ef."Name" = 'AnchorRecordUUID')
  )
ON CONFLICT DO NOTHING;
