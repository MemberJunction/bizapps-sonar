-- =============================================================================
-- BizApps Sonar v7.0.x -- Refresh vwScores & vwScoreHistories for AnchorRecordUUID
-- =============================================================================
-- V202612081500__v0.9.x__RecordAccess_RLS.sql added the persisted computed
-- AnchorRecordUUID column to Score and ScoreHistory and bound RowLevelSecurityFilter
-- predicates ('UI: Accessible Scores', 'UI: Accessible Score Histories') that
-- reference [Score].[AnchorRecordUUID] and [ScoreHistory].[AnchorRecordUUID].
--
-- Because vwScores and vwScoreHistories select `s.*` and were created before
-- AnchorRecordUUID existed, SQL Server's cached view metadata omits the new
-- column until sp_refreshview is called. Without this refresh, MJ's RunView
-- (which rewrites RLS predicates onto the base view) fails with:
--   Invalid column name 'AnchorRecordUUID'.
--
-- Idempotent and safe to run on fresh installs and all upgrade paths.
-- =============================================================================

IF OBJECT_ID(N'[${flyway:defaultSchema}].[vwScores]', N'V') IS NOT NULL
    EXEC sys.sp_refreshview N'[${flyway:defaultSchema}].[vwScores]';
GO

IF OBJECT_ID(N'[${flyway:defaultSchema}].[vwScoreHistories]', N'V') IS NOT NULL
    EXEC sys.sp_refreshview N'[${flyway:defaultSchema}].[vwScoreHistories]';
GO
