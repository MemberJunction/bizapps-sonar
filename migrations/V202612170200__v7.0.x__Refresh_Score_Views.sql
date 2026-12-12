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
-- This migration also registers the read-only EntityField metadata rows for
-- AnchorRecordUUID on 'MJ_BizApps_Sonar: Scores' and 'MJ_BizApps_Sonar: Score Histories'
-- so GenericDatabaseProvider.Load (`SELECT *` -> `SetMany(data, false)`) recognizes
-- the column returned by vwScores and vwScoreHistories.
--
-- Idempotent and safe to run on fresh installs and all upgrade paths.
-- =============================================================================

IF OBJECT_ID(N'[${flyway:defaultSchema}].[vwScores]', N'V') IS NOT NULL
    EXEC sys.sp_refreshview N'[${flyway:defaultSchema}].[vwScores]';
GO

IF OBJECT_ID(N'[${flyway:defaultSchema}].[vwScoreHistories]', N'V') IS NOT NULL
    EXEC sys.sp_refreshview N'[${flyway:defaultSchema}].[vwScoreHistories]';
GO

-- Register AnchorRecordUUID EntityField on MJ_BizApps_Sonar: Scores
INSERT INTO [${mjSchema}].[EntityField] (
    [ID],
    [EntityID],
    [Sequence],
    [Name],
    [DisplayName],
    [Description],
    [Type],
    [Length],
    [Precision],
    [Scale],
    [AllowsNull],
    [DefaultValue],
    [AutoIncrement],
    [AllowUpdateAPI],
    [AllowUpdateInView],
    [IsVirtual],
    [IsComputed],
    [IsNameField],
    [IncludeInUserSearchAPI],
    [IncludeRelatedEntityNameFieldInBaseView],
    [IncludeInGeneratedForm],
    [DefaultInView],
    [IsPrimaryKey],
    [IsUnique],
    [RelatedEntityDisplayType],
    [AutoUpdateDescription],
    [AutoUpdateDisplayName],
    [AutoUpdateIncludeInUserSearchAPI]
)
SELECT
    '9B4C2E7A-8D15-4F31-A6E2-1C5B8F904D3A',
    e.[ID],
    ISNULL((SELECT MAX(ef.[Sequence]) FROM [${mjSchema}].[EntityField] ef WHERE ef.[EntityID] = e.[ID]), 0) + 1,
    N'AnchorRecordUUID',
    N'Anchor Record UUID',
    N'Persisted computed UUID extracted from AnchorRecordID for indexed RecordAccessGrant RLS lookups.',
    N'uniqueidentifier',
    16,
    0,
    0,
    1,
    NULL,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    N'Search',
    1,
    1,
    1
FROM [${mjSchema}].[Entity] e
WHERE e.[Name] = N'MJ_BizApps_Sonar: Scores'
  AND NOT EXISTS (
      SELECT 1
      FROM [${mjSchema}].[EntityField] ef
      WHERE ef.[ID] = '9B4C2E7A-8D15-4F31-A6E2-1C5B8F904D3A'
         OR (ef.[EntityID] = e.[ID] AND ef.[Name] = N'AnchorRecordUUID')
  );
GO

-- Register AnchorRecordUUID EntityField on MJ_BizApps_Sonar: Score Histories
INSERT INTO [${mjSchema}].[EntityField] (
    [ID],
    [EntityID],
    [Sequence],
    [Name],
    [DisplayName],
    [Description],
    [Type],
    [Length],
    [Precision],
    [Scale],
    [AllowsNull],
    [DefaultValue],
    [AutoIncrement],
    [AllowUpdateAPI],
    [AllowUpdateInView],
    [IsVirtual],
    [IsComputed],
    [IsNameField],
    [IncludeInUserSearchAPI],
    [IncludeRelatedEntityNameFieldInBaseView],
    [IncludeInGeneratedForm],
    [DefaultInView],
    [IsPrimaryKey],
    [IsUnique],
    [RelatedEntityDisplayType],
    [AutoUpdateDescription],
    [AutoUpdateDisplayName],
    [AutoUpdateIncludeInUserSearchAPI]
)
SELECT
    '3E7A1D9C-4B28-4E62-9F14-7A2C6D815E9B',
    e.[ID],
    ISNULL((SELECT MAX(ef.[Sequence]) FROM [${mjSchema}].[EntityField] ef WHERE ef.[EntityID] = e.[ID]), 0) + 1,
    N'AnchorRecordUUID',
    N'Anchor Record UUID',
    N'Persisted computed UUID extracted from AnchorRecordID for indexed RecordAccessGrant RLS lookups.',
    N'uniqueidentifier',
    16,
    0,
    0,
    1,
    NULL,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    N'Search',
    1,
    1,
    1
FROM [${mjSchema}].[Entity] e
WHERE e.[Name] = N'MJ_BizApps_Sonar: Score Histories'
  AND NOT EXISTS (
      SELECT 1
      FROM [${mjSchema}].[EntityField] ef
      WHERE ef.[ID] = '3E7A1D9C-4B28-4E62-9F14-7A2C6D815E9B'
         OR (ef.[EntityID] = e.[ID] AND ef.[Name] = N'AnchorRecordUUID')
  );
GO
