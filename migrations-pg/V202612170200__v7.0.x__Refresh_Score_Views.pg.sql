-- @mj-pg-provenance: split-bake v1 source=V202612170200__v7.0.x__Refresh_Score_Views.sql source-sha256=38bb2139e04230df18e3906c6ffbc131a7e6f3afcefdb6279dc1f29db0909fc4 mode=baked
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
