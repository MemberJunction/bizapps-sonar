-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202610171645__v0.8.x__SaveReturnMode_DatestampsOnly_StoredProcedures.sql
-- Split-and-regenerate with INLINE NATIVE CodeGen baking: hand-written DDL transpiled
-- (AST dialect), metadata DML inline, and CodeGen objects (views/sprocs/triggers/grants)
-- baked natively from `mj codegen`. Applies standalone via `mj migrate` — no deploy codegen.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS __mj_BizAppsSonar;
SET search_path TO __mj_BizAppsSonar, public;
SET standard_conforming_strings = on;

-- V202610171645__v0.8.x__SaveReturnMode_DatestampsOnly_StoredProcedures.sql — no DDL to translate.
-- CodeGen objects are regenerated natively via `mj codegen` on PG.

-- ===================== CodeGen (native PG, baked) =====================

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Factor Contributions
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_factor_contribution_score_id"
    ON "__mj_bizappssonar"."ScoreFactorContribution" ("ScoreID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_factor_contribution_model_factor_id"
    ON "__mj_bizappssonar"."ScoreFactorContribution" ("ModelFactorID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_factor_contribution_factor_id"
    ON "__mj_bizappssonar"."ScoreFactorContribution" ("FactorID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Factor Contributions
-- Item: vwScoreFactorContributions
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      MJ_BizApps_Sonar: Score Factor Contributions
-----               SCHEMA:      __mj_bizappssonar
-----               BASE TABLE:  ScoreFactorContribution
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappssonar"."vwScoreFactorContributions"
AS
SELECT
    s.*,
    mjbizappssonarFactor_FactorID."Name" AS "Factor"
FROM
    "__mj_bizappssonar"."ScoreFactorContribution" AS s
INNER JOIN
    "__mj_bizappssonar"."Factor" AS mjbizappssonarFactor_FactorID
  ON
    "s"."FactorID" = mjbizappssonarFactor_FactorID."ID"
$vsql$;
  rec RECORD;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- 42P16: column rename/reorder/type change. CREATE OR REPLACE can't handle
  -- non-additive shape changes — must DROP CASCADE + recreate. CASCADE drops
  -- every dependent view (anything that JOINs this view in its body), so we
  -- capture each dependent's definition + grants BEFORE the drop and replay
  -- them afterward (best-effort). Without this, on a fresh-DB replay where
  -- one entity's wrapper triggers (e.g. vwAIModelTypes shape changed since
  -- baseline V202605021056), CASCADE wipes downstream views (vwAIModels)
  -- that the wrapper for this entity doesn't know how to recreate, and
  -- those views stay permanently missing.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_deps (
    schema_name TEXT,
    view_name   TEXT,
    relkind     CHAR(1),
    definition  TEXT,
    grants_sql  TEXT,
    depth       INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_deps;

  -- Every view that DROP ... CASCADE removes: direct dependents AND theirs, transitively.
  -- Capturing only direct dependents restored vwTestRuns after a vwTestSuiteRuns regen but
  -- not vwConversations / vwConversationDetails, which select from vwTestRuns — they and their
  -- CRUD functions stayed permanently missing. depth is the LONGEST path from the target, so
  -- replaying in depth order always recreates a view after every view it reads.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_dep_oids (
    view_oid OID,
    depth    INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_dep_oids;
  INSERT INTO _vw_regen_dep_oids (view_oid, depth)
  WITH RECURSIVE deps(view_oid, depth) AS (
      SELECT DISTINCT dc.oid, 1
      FROM pg_depend d
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      JOIN pg_class tc ON tc.oid = d.refobjid
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE tn.nspname = '__mj_bizappssonar'
        AND tc.relname = 'vwScoreFactorContributions'
        AND tc.relkind IN ('v', 'm')
        AND dc.oid <> tc.oid
    UNION
      SELECT dc.oid, deps.depth + 1
      FROM deps
      JOIN pg_depend d ON d.refobjid = deps.view_oid
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      WHERE dc.oid <> deps.view_oid
        AND deps.depth < 50
  )
  SELECT view_oid, MAX(depth) FROM deps GROUP BY view_oid;

  -- Capture dependent FUNCTIONS too. CASCADE drops every function with
  -- RETURNS SETOF <view> (the codegen-emitted spCreate/spUpdate/spDelete
  -- pattern) when the target view is dropped. Without restoring them,
  -- post-codegen CRUD validation reports those routines as missing —
  -- e.g. "MJ: Recommendation Items → missing create routine
  -- spCreateRecommendationItem" — even though the next codegen pass
  -- emits them. The restored definitions are pg_get_functiondef() output
  -- which is a complete CREATE OR REPLACE FUNCTION statement plus a
  -- trailing semicolon; replaying them verbatim recreates the function
  -- with its original body, parameter list, and return type.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_fn_deps (
    schema_name TEXT,
    fn_name     TEXT,
    fn_oid      OID,
    definition  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_fn_deps;

  -- Capture dependents. NOTES on the grants_sql build:
  --   - Resolve role name via pg_get_userbyid(oid) — returns the bare,
  --     unquoted role name (or 'unknown (OID=N)' if the oid no longer
  --     exists). pg_get_userbyid is a public catalog function available to
  --     every database user, including unprivileged accounts on managed
  --     PostgreSQL services (Amazon RDS, Azure Database for PostgreSQL,
  --     Cloud SQL) where pg_authid is restricted to the rds_superuser /
  --     azure_pg_admin / cloudsqlsuperuser group. Earlier revisions joined
  --     to pg_authid which works on self-hosted PG but fails with
  --     "permission denied for table pg_authid" on managed services.
  --   - The earlier (broken) approach cast (aclexplode).grantee::regrole::text
  --     which RETURNS the role name pre-quoted when it contains uppercase
  --     (e.g. cdp_Developer comes back already wrapped); calling quote_ident
  --     on the already-quoted string double-wrapped and the GRANT failed at
  --     replay with "role does not exist". Using
  --     pg_get_userbyid returns a bare name and lets quote_ident wrap it
  --     correctly exactly once.
  --   - PUBLIC is grantee oid 0; pg_get_userbyid(0) returns 'unknown
  --     (OID=0)' so handle the PUBLIC case explicitly and use it as the
  --     literal 'PUBLIC' rather than quote_ident on the synthetic name.
  INSERT INTO _vw_regen_deps (schema_name, view_name, relkind, definition, grants_sql, depth)
  SELECT
      dn.nspname,
      dc.relname,
      dc.relkind,
      pg_get_viewdef(dc.oid),
      (SELECT string_agg(
          'GRANT ' || g.privilege || ' ON ' || quote_ident(dn.nspname) || '.' || quote_ident(dc.relname) ||
          ' TO ' || (CASE WHEN g.grantee_oid = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee_oid)) END) || ';',
          E'
')
       FROM (
           SELECT (aclexplode(dc.relacl)).grantee AS grantee_oid,
                  (aclexplode(dc.relacl)).privilege_type AS privilege
       ) g
       WHERE g.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
      o.depth
  FROM _vw_regen_dep_oids o
  JOIN pg_class dc ON dc.oid = o.view_oid
  JOIN pg_namespace dn ON dn.oid = dc.relnamespace;

  -- Capture dependent functions. Two paths matter on PG:
  --   1. Functions whose RETURN type references the view (RETURNS SETOF
  --      <view>) — pg_depend records this as type=pg_type → pg_class.
  --   2. Functions whose body references the view (used by sql functions
  --      and by some plpgsql edge cases) — pg_depend records this as
  --      pg_proc → pg_class.
  -- pg_get_functiondef returns a complete CREATE OR REPLACE FUNCTION
  -- statement that we replay verbatim. We DO include RETURNS-only
  -- references because that's the dominant codegen pattern (sp* CRUD
  -- functions all RETURNS SETOF the matching vwX).
  -- The set is the target view plus every view captured above, because CASCADE drops the
  -- functions of each of them, not only the target's.
  INSERT INTO _vw_regen_fn_deps (schema_name, fn_name, fn_oid, definition)
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_proc pp
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE pp.prokind IN ('f', 'p')
    AND EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE (c.oid IN (SELECT view_oid FROM _vw_regen_dep_oids)
             OR c.oid = (SELECT tc.oid FROM pg_class tc
                         JOIN pg_namespace tn ON tn.oid = tc.relnamespace
                         WHERE tn.nspname = '__mj_bizappssonar'
                           AND tc.relname = 'vwScoreFactorContributions'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappssonar"."vwScoreFactorContributions" CASCADE;
  EXECUTE vsql;

  -- Replay captured dependents. Best-effort: log + continue on failure.
  -- IMPORTANT: the CREATE VIEW and the GRANTs run in SEPARATE inner BEGIN
  -- blocks. PL/pgSQL's BEGIN ... EXCEPTION creates an implicit savepoint
  -- and rolls back EVERY statement in the block on any exception. If we
  -- combined CREATE+GRANT in one block and a GRANT failed (e.g. role not
  -- present in target environment), the just-recreated VIEW would also
  -- get rolled back and stay missing — the exact failure mode this
  -- wrapper exists to prevent.
  FOR rec IN SELECT schema_name, view_name, relkind, definition, grants_sql FROM _vw_regen_deps ORDER BY depth, view_name LOOP
    BEGIN
      IF rec.relkind = 'm' THEN
        EXECUTE 'CREATE MATERIALIZED VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      ELSE
        EXECUTE 'CREATE VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent %.%: %', rec.schema_name, rec.view_name, SQLERRM;
    END;

    IF rec.grants_sql IS NOT NULL THEN
      BEGIN
        EXECUTE rec.grants_sql;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Best-effort grant restore skipped %.%: %', rec.schema_name, rec.view_name, SQLERRM;
      END;
    END IF;
  END LOOP;

  -- Replay captured dependent functions AFTER all dependent views are
  -- restored — most codegen-emitted sp* functions reference both the
  -- target view AND the dependent views in their bodies/return types.
  -- Wrapped per-function in its own savepoint so a single failure
  -- doesn't poison subsequent restores or the just-recreated target.
  FOR rec IN SELECT schema_name, fn_name, definition FROM _vw_regen_fn_deps LOOP
    BEGIN
      EXECUTE rec.definition;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent function %.%: %', rec.schema_name, rec.fn_name, SQLERRM;
    END;
  END LOOP;

  DROP TABLE _vw_regen_deps;
  DROP TABLE _vw_regen_dep_oids;
  DROP TABLE _vw_regen_fn_deps;
END $vw_regen$;
GRANT SELECT ON "__mj_bizappssonar"."vwScoreFactorContributions" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreFactorContributions" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreFactorContributions" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Factor Contributions
-- Item: spCreateScoreFactorContribution
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR ScoreFactorContribution
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateScoreFactorContribution'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spCreateScoreFactorContribution"(
    p_id UUID DEFAULT NULL,
    p_scoreid UUID DEFAULT NULL,
    p_modelfactorid UUID DEFAULT NULL,
    p_factorid UUID DEFAULT NULL,
    p_rawvalue_clear boolean DEFAULT false,
    p_rawvalue decimal(18, 6) DEFAULT NULL,
    p_normalizedvalue_clear boolean DEFAULT false,
    p_normalizedvalue decimal(9, 4) DEFAULT NULL,
    p_weightedcontribution_clear boolean DEFAULT false,
    p_weightedcontribution decimal(12, 4) DEFAULT NULL,
    p_percentoftotal_clear boolean DEFAULT false,
    p_percentoftotal decimal(5, 4) DEFAULT NULL,
    p_contributiondelta_clear boolean DEFAULT false,
    p_contributiondelta decimal(12, 4) DEFAULT NULL,
    p_haddata BOOLEAN DEFAULT NULL,
    p_missingdataapplied BOOLEAN DEFAULT NULL,
    p_detailjson_clear boolean DEFAULT false,
    p_detailjson TEXT DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappssonar"."ScoreFactorContribution"
        (
            "ID",
            "ScoreID",
                "ModelFactorID",
                "FactorID",
                "RawValue",
                "NormalizedValue",
                "WeightedContribution",
                "PercentOfTotal",
                "ContributionDelta",
                "HadData",
                "MissingDataApplied",
                "DetailJSON"
        )
    VALUES
        (
            v_new_id,
            p_scoreid,
                p_modelfactorid,
                p_factorid,
                CASE WHEN p_rawvalue_clear = true THEN NULL ELSE COALESCE(p_rawvalue, NULL) END,
                CASE WHEN p_normalizedvalue_clear = true THEN NULL ELSE COALESCE(p_normalizedvalue, NULL) END,
                CASE WHEN p_weightedcontribution_clear = true THEN NULL ELSE COALESCE(p_weightedcontribution, NULL) END,
                CASE WHEN p_percentoftotal_clear = true THEN NULL ELSE COALESCE(p_percentoftotal, NULL) END,
                CASE WHEN p_contributiondelta_clear = true THEN NULL ELSE COALESCE(p_contributiondelta, NULL) END,
                COALESCE(p_haddata, FALSE),
                COALESCE(p_missingdataapplied, FALSE),
                CASE WHEN p_detailjson_clear = true THEN NULL ELSE COALESCE(p_detailjson, NULL) END
        )
    ;

    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreFactorContribution"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreFactorContribution" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreFactorContribution" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Factor Contributions
-- Item: spUpdateScoreFactorContribution
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR ScoreFactorContribution
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateScoreFactorContribution'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spUpdateScoreFactorContribution"(
    p_id UUID,
    p_scoreid UUID DEFAULT NULL,
    p_modelfactorid UUID DEFAULT NULL,
    p_factorid UUID DEFAULT NULL,
    p_rawvalue_clear boolean DEFAULT false,
    p_rawvalue decimal(18, 6) DEFAULT NULL,
    p_normalizedvalue_clear boolean DEFAULT false,
    p_normalizedvalue decimal(9, 4) DEFAULT NULL,
    p_weightedcontribution_clear boolean DEFAULT false,
    p_weightedcontribution decimal(12, 4) DEFAULT NULL,
    p_percentoftotal_clear boolean DEFAULT false,
    p_percentoftotal decimal(5, 4) DEFAULT NULL,
    p_contributiondelta_clear boolean DEFAULT false,
    p_contributiondelta decimal(12, 4) DEFAULT NULL,
    p_haddata BOOLEAN DEFAULT NULL,
    p_missingdataapplied BOOLEAN DEFAULT NULL,
    p_detailjson_clear boolean DEFAULT false,
    p_detailjson TEXT DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappssonar"."ScoreFactorContribution"
    SET
        "ScoreID" = COALESCE(p_scoreid, "ScoreID"),
        "ModelFactorID" = COALESCE(p_modelfactorid, "ModelFactorID"),
        "FactorID" = COALESCE(p_factorid, "FactorID"),
        "RawValue" = CASE WHEN p_rawvalue_clear = true THEN NULL ELSE COALESCE(p_rawvalue, "RawValue") END,
        "NormalizedValue" = CASE WHEN p_normalizedvalue_clear = true THEN NULL ELSE COALESCE(p_normalizedvalue, "NormalizedValue") END,
        "WeightedContribution" = CASE WHEN p_weightedcontribution_clear = true THEN NULL ELSE COALESCE(p_weightedcontribution, "WeightedContribution") END,
        "PercentOfTotal" = CASE WHEN p_percentoftotal_clear = true THEN NULL ELSE COALESCE(p_percentoftotal, "PercentOfTotal") END,
        "ContributionDelta" = CASE WHEN p_contributiondelta_clear = true THEN NULL ELSE COALESCE(p_contributiondelta, "ContributionDelta") END,
        "HadData" = COALESCE(p_haddata, "HadData"),
        "MissingDataApplied" = COALESCE(p_missingdataapplied, "MissingDataApplied"),
        "DetailJSON" = CASE WHEN p_detailjson_clear = true THEN NULL ELSE COALESCE(p_detailjson, "DetailJSON") END
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreFactorContribution"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreFactorContribution" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreFactorContribution" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ScoreFactorContribution table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_factor_contribution"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_score_factor_contribution" ON "__mj_bizappssonar"."ScoreFactorContribution";

CREATE TRIGGER "trg_update_score_factor_contribution"
BEFORE UPDATE ON "__mj_bizappssonar"."ScoreFactorContribution"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_factor_contribution"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Factor Contributions
-- Item: spDeleteScoreFactorContribution
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR ScoreFactorContribution
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteScoreFactorContribution'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spDeleteScoreFactorContribution"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappssonar"."ScoreFactorContribution"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreFactorContribution" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreFactorContribution" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Histories
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_history_score_model_id"
    ON "__mj_bizappssonar"."ScoreHistory" ("ScoreModelID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_history_score_model_version_id"
    ON "__mj_bizappssonar"."ScoreHistory" ("ScoreModelVersionID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_history_anchor_entity_id"
    ON "__mj_bizappssonar"."ScoreHistory" ("AnchorEntityID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_history_band_id"
    ON "__mj_bizappssonar"."ScoreHistory" ("BandID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Histories
-- Item: vwScoreHistories
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      MJ_BizApps_Sonar: Score Histories
-----               SCHEMA:      __mj_bizappssonar
-----               BASE TABLE:  ScoreHistory
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappssonar"."vwScoreHistories"
AS
SELECT
    s.*,
    mjbizappssonarScoreModel_ScoreModelID."Name" AS "ScoreModel",
    MJEntity_AnchorEntityID."Name" AS "AnchorEntity"
FROM
    "__mj_bizappssonar"."ScoreHistory" AS s
INNER JOIN
    "__mj_bizappssonar"."ScoreModel" AS mjbizappssonarScoreModel_ScoreModelID
  ON
    "s"."ScoreModelID" = mjbizappssonarScoreModel_ScoreModelID."ID"
INNER JOIN
    "__mj"."Entity" AS MJEntity_AnchorEntityID
  ON
    "s"."AnchorEntityID" = MJEntity_AnchorEntityID."ID"
$vsql$;
  rec RECORD;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- 42P16: column rename/reorder/type change. CREATE OR REPLACE can't handle
  -- non-additive shape changes — must DROP CASCADE + recreate. CASCADE drops
  -- every dependent view (anything that JOINs this view in its body), so we
  -- capture each dependent's definition + grants BEFORE the drop and replay
  -- them afterward (best-effort). Without this, on a fresh-DB replay where
  -- one entity's wrapper triggers (e.g. vwAIModelTypes shape changed since
  -- baseline V202605021056), CASCADE wipes downstream views (vwAIModels)
  -- that the wrapper for this entity doesn't know how to recreate, and
  -- those views stay permanently missing.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_deps (
    schema_name TEXT,
    view_name   TEXT,
    relkind     CHAR(1),
    definition  TEXT,
    grants_sql  TEXT,
    depth       INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_deps;

  -- Every view that DROP ... CASCADE removes: direct dependents AND theirs, transitively.
  -- Capturing only direct dependents restored vwTestRuns after a vwTestSuiteRuns regen but
  -- not vwConversations / vwConversationDetails, which select from vwTestRuns — they and their
  -- CRUD functions stayed permanently missing. depth is the LONGEST path from the target, so
  -- replaying in depth order always recreates a view after every view it reads.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_dep_oids (
    view_oid OID,
    depth    INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_dep_oids;
  INSERT INTO _vw_regen_dep_oids (view_oid, depth)
  WITH RECURSIVE deps(view_oid, depth) AS (
      SELECT DISTINCT dc.oid, 1
      FROM pg_depend d
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      JOIN pg_class tc ON tc.oid = d.refobjid
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE tn.nspname = '__mj_bizappssonar'
        AND tc.relname = 'vwScoreHistories'
        AND tc.relkind IN ('v', 'm')
        AND dc.oid <> tc.oid
    UNION
      SELECT dc.oid, deps.depth + 1
      FROM deps
      JOIN pg_depend d ON d.refobjid = deps.view_oid
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      WHERE dc.oid <> deps.view_oid
        AND deps.depth < 50
  )
  SELECT view_oid, MAX(depth) FROM deps GROUP BY view_oid;

  -- Capture dependent FUNCTIONS too. CASCADE drops every function with
  -- RETURNS SETOF <view> (the codegen-emitted spCreate/spUpdate/spDelete
  -- pattern) when the target view is dropped. Without restoring them,
  -- post-codegen CRUD validation reports those routines as missing —
  -- e.g. "MJ: Recommendation Items → missing create routine
  -- spCreateRecommendationItem" — even though the next codegen pass
  -- emits them. The restored definitions are pg_get_functiondef() output
  -- which is a complete CREATE OR REPLACE FUNCTION statement plus a
  -- trailing semicolon; replaying them verbatim recreates the function
  -- with its original body, parameter list, and return type.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_fn_deps (
    schema_name TEXT,
    fn_name     TEXT,
    fn_oid      OID,
    definition  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_fn_deps;

  -- Capture dependents. NOTES on the grants_sql build:
  --   - Resolve role name via pg_get_userbyid(oid) — returns the bare,
  --     unquoted role name (or 'unknown (OID=N)' if the oid no longer
  --     exists). pg_get_userbyid is a public catalog function available to
  --     every database user, including unprivileged accounts on managed
  --     PostgreSQL services (Amazon RDS, Azure Database for PostgreSQL,
  --     Cloud SQL) where pg_authid is restricted to the rds_superuser /
  --     azure_pg_admin / cloudsqlsuperuser group. Earlier revisions joined
  --     to pg_authid which works on self-hosted PG but fails with
  --     "permission denied for table pg_authid" on managed services.
  --   - The earlier (broken) approach cast (aclexplode).grantee::regrole::text
  --     which RETURNS the role name pre-quoted when it contains uppercase
  --     (e.g. cdp_Developer comes back already wrapped); calling quote_ident
  --     on the already-quoted string double-wrapped and the GRANT failed at
  --     replay with "role does not exist". Using
  --     pg_get_userbyid returns a bare name and lets quote_ident wrap it
  --     correctly exactly once.
  --   - PUBLIC is grantee oid 0; pg_get_userbyid(0) returns 'unknown
  --     (OID=0)' so handle the PUBLIC case explicitly and use it as the
  --     literal 'PUBLIC' rather than quote_ident on the synthetic name.
  INSERT INTO _vw_regen_deps (schema_name, view_name, relkind, definition, grants_sql, depth)
  SELECT
      dn.nspname,
      dc.relname,
      dc.relkind,
      pg_get_viewdef(dc.oid),
      (SELECT string_agg(
          'GRANT ' || g.privilege || ' ON ' || quote_ident(dn.nspname) || '.' || quote_ident(dc.relname) ||
          ' TO ' || (CASE WHEN g.grantee_oid = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee_oid)) END) || ';',
          E'
')
       FROM (
           SELECT (aclexplode(dc.relacl)).grantee AS grantee_oid,
                  (aclexplode(dc.relacl)).privilege_type AS privilege
       ) g
       WHERE g.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
      o.depth
  FROM _vw_regen_dep_oids o
  JOIN pg_class dc ON dc.oid = o.view_oid
  JOIN pg_namespace dn ON dn.oid = dc.relnamespace;

  -- Capture dependent functions. Two paths matter on PG:
  --   1. Functions whose RETURN type references the view (RETURNS SETOF
  --      <view>) — pg_depend records this as type=pg_type → pg_class.
  --   2. Functions whose body references the view (used by sql functions
  --      and by some plpgsql edge cases) — pg_depend records this as
  --      pg_proc → pg_class.
  -- pg_get_functiondef returns a complete CREATE OR REPLACE FUNCTION
  -- statement that we replay verbatim. We DO include RETURNS-only
  -- references because that's the dominant codegen pattern (sp* CRUD
  -- functions all RETURNS SETOF the matching vwX).
  -- The set is the target view plus every view captured above, because CASCADE drops the
  -- functions of each of them, not only the target's.
  INSERT INTO _vw_regen_fn_deps (schema_name, fn_name, fn_oid, definition)
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_proc pp
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE pp.prokind IN ('f', 'p')
    AND EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE (c.oid IN (SELECT view_oid FROM _vw_regen_dep_oids)
             OR c.oid = (SELECT tc.oid FROM pg_class tc
                         JOIN pg_namespace tn ON tn.oid = tc.relnamespace
                         WHERE tn.nspname = '__mj_bizappssonar'
                           AND tc.relname = 'vwScoreHistories'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappssonar"."vwScoreHistories" CASCADE;
  EXECUTE vsql;

  -- Replay captured dependents. Best-effort: log + continue on failure.
  -- IMPORTANT: the CREATE VIEW and the GRANTs run in SEPARATE inner BEGIN
  -- blocks. PL/pgSQL's BEGIN ... EXCEPTION creates an implicit savepoint
  -- and rolls back EVERY statement in the block on any exception. If we
  -- combined CREATE+GRANT in one block and a GRANT failed (e.g. role not
  -- present in target environment), the just-recreated VIEW would also
  -- get rolled back and stay missing — the exact failure mode this
  -- wrapper exists to prevent.
  FOR rec IN SELECT schema_name, view_name, relkind, definition, grants_sql FROM _vw_regen_deps ORDER BY depth, view_name LOOP
    BEGIN
      IF rec.relkind = 'm' THEN
        EXECUTE 'CREATE MATERIALIZED VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      ELSE
        EXECUTE 'CREATE VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent %.%: %', rec.schema_name, rec.view_name, SQLERRM;
    END;

    IF rec.grants_sql IS NOT NULL THEN
      BEGIN
        EXECUTE rec.grants_sql;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Best-effort grant restore skipped %.%: %', rec.schema_name, rec.view_name, SQLERRM;
      END;
    END IF;
  END LOOP;

  -- Replay captured dependent functions AFTER all dependent views are
  -- restored — most codegen-emitted sp* functions reference both the
  -- target view AND the dependent views in their bodies/return types.
  -- Wrapped per-function in its own savepoint so a single failure
  -- doesn't poison subsequent restores or the just-recreated target.
  FOR rec IN SELECT schema_name, fn_name, definition FROM _vw_regen_fn_deps LOOP
    BEGIN
      EXECUTE rec.definition;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent function %.%: %', rec.schema_name, rec.fn_name, SQLERRM;
    END;
  END LOOP;

  DROP TABLE _vw_regen_deps;
  DROP TABLE _vw_regen_dep_oids;
  DROP TABLE _vw_regen_fn_deps;
END $vw_regen$;
GRANT SELECT ON "__mj_bizappssonar"."vwScoreHistories" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreHistories" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreHistories" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Histories
-- Item: spCreateScoreHistory
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR ScoreHistory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateScoreHistory'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spCreateScoreHistory"(
    p_id UUID DEFAULT NULL,
    p_scoremodelid UUID DEFAULT NULL,
    p_scoremodelversionid UUID DEFAULT NULL,
    p_anchorentityid UUID DEFAULT NULL,
    p_anchorrecordid varchar(450) DEFAULT NULL,
    p_normalizedscore_clear boolean DEFAULT false,
    p_normalizedscore decimal(9, 4) DEFAULT NULL,
    p_bandid_clear boolean DEFAULT false,
    p_bandid UUID DEFAULT NULL,
    p_asofdate_clear boolean DEFAULT false,
    p_asofdate TIMESTAMPTZ DEFAULT NULL,
    p_computedat TIMESTAMPTZ DEFAULT NULL,
    p_datacompleteness_clear boolean DEFAULT false,
    p_datacompleteness decimal(5, 4) DEFAULT NULL,
    p_confidence_clear boolean DEFAULT false,
    p_confidence decimal(5, 4) DEFAULT NULL,
    p_contributionsjson_clear boolean DEFAULT false,
    p_contributionsjson TEXT DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappssonar"."ScoreHistory"
        (
            "ID",
            "ScoreModelID",
                "ScoreModelVersionID",
                "AnchorEntityID",
                "AnchorRecordID",
                "NormalizedScore",
                "BandID",
                "AsOfDate",
                "ComputedAt",
                "DataCompleteness",
                "Confidence",
                "ContributionsJSON"
        )
    VALUES
        (
            v_new_id,
            p_scoremodelid,
                p_scoremodelversionid,
                p_anchorentityid,
                p_anchorrecordid,
                CASE WHEN p_normalizedscore_clear = true THEN NULL ELSE COALESCE(p_normalizedscore, NULL) END,
                CASE WHEN p_bandid_clear = true THEN NULL ELSE COALESCE(p_bandid, NULL) END,
                CASE WHEN p_asofdate_clear = true THEN NULL ELSE COALESCE(p_asofdate, NULL) END,
                COALESCE(p_computedat, NOW() AT TIME ZONE 'UTC'),
                CASE WHEN p_datacompleteness_clear = true THEN NULL ELSE COALESCE(p_datacompleteness, NULL) END,
                CASE WHEN p_confidence_clear = true THEN NULL ELSE COALESCE(p_confidence, NULL) END,
                CASE WHEN p_contributionsjson_clear = true THEN NULL ELSE COALESCE(p_contributionsjson, NULL) END
        )
    ;

    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreHistory"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreHistory" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreHistory" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Histories
-- Item: spUpdateScoreHistory
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR ScoreHistory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateScoreHistory'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spUpdateScoreHistory"(
    p_id UUID,
    p_scoremodelid UUID DEFAULT NULL,
    p_scoremodelversionid UUID DEFAULT NULL,
    p_anchorentityid UUID DEFAULT NULL,
    p_anchorrecordid varchar(450) DEFAULT NULL,
    p_normalizedscore_clear boolean DEFAULT false,
    p_normalizedscore decimal(9, 4) DEFAULT NULL,
    p_bandid_clear boolean DEFAULT false,
    p_bandid UUID DEFAULT NULL,
    p_asofdate_clear boolean DEFAULT false,
    p_asofdate TIMESTAMPTZ DEFAULT NULL,
    p_computedat TIMESTAMPTZ DEFAULT NULL,
    p_datacompleteness_clear boolean DEFAULT false,
    p_datacompleteness decimal(5, 4) DEFAULT NULL,
    p_confidence_clear boolean DEFAULT false,
    p_confidence decimal(5, 4) DEFAULT NULL,
    p_contributionsjson_clear boolean DEFAULT false,
    p_contributionsjson TEXT DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappssonar"."ScoreHistory"
    SET
        "ScoreModelID" = COALESCE(p_scoremodelid, "ScoreModelID"),
        "ScoreModelVersionID" = COALESCE(p_scoremodelversionid, "ScoreModelVersionID"),
        "AnchorEntityID" = COALESCE(p_anchorentityid, "AnchorEntityID"),
        "AnchorRecordID" = COALESCE(p_anchorrecordid, "AnchorRecordID"),
        "NormalizedScore" = CASE WHEN p_normalizedscore_clear = true THEN NULL ELSE COALESCE(p_normalizedscore, "NormalizedScore") END,
        "BandID" = CASE WHEN p_bandid_clear = true THEN NULL ELSE COALESCE(p_bandid, "BandID") END,
        "AsOfDate" = CASE WHEN p_asofdate_clear = true THEN NULL ELSE COALESCE(p_asofdate, "AsOfDate") END,
        "ComputedAt" = COALESCE(p_computedat, "ComputedAt"),
        "DataCompleteness" = CASE WHEN p_datacompleteness_clear = true THEN NULL ELSE COALESCE(p_datacompleteness, "DataCompleteness") END,
        "Confidence" = CASE WHEN p_confidence_clear = true THEN NULL ELSE COALESCE(p_confidence, "Confidence") END,
        "ContributionsJSON" = CASE WHEN p_contributionsjson_clear = true THEN NULL ELSE COALESCE(p_contributionsjson, "ContributionsJSON") END
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreHistory"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreHistory" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreHistory" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ScoreHistory table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_history"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_score_history" ON "__mj_bizappssonar"."ScoreHistory";

CREATE TRIGGER "trg_update_score_history"
BEFORE UPDATE ON "__mj_bizappssonar"."ScoreHistory"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_history"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Histories
-- Item: spDeleteScoreHistory
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR ScoreHistory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteScoreHistory'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spDeleteScoreHistory"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappssonar"."ScoreHistory"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreHistory" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreHistory" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Model Audit Events
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_model_audit_event_score_model_id"
    ON "__mj_bizappssonar"."ScoreModelAuditEvent" ("ScoreModelID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_score_model_audit_event_changed_by_user_id"
    ON "__mj_bizappssonar"."ScoreModelAuditEvent" ("ChangedByUserID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Model Audit Events
-- Item: vwScoreModelAuditEvents
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      MJ_BizApps_Sonar: Score Model Audit Events
-----               SCHEMA:      __mj_bizappssonar
-----               BASE TABLE:  ScoreModelAuditEvent
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappssonar"."vwScoreModelAuditEvents"
AS
SELECT
    s.*,
    mjbizappssonarScoreModel_ScoreModelID."Name" AS "ScoreModel",
    MJUser_ChangedByUserID."Name" AS "ChangedByUser"
FROM
    "__mj_bizappssonar"."ScoreModelAuditEvent" AS s
INNER JOIN
    "__mj_bizappssonar"."ScoreModel" AS mjbizappssonarScoreModel_ScoreModelID
  ON
    "s"."ScoreModelID" = mjbizappssonarScoreModel_ScoreModelID."ID"
LEFT OUTER JOIN
    "__mj"."User" AS MJUser_ChangedByUserID
  ON
    "s"."ChangedByUserID" = MJUser_ChangedByUserID."ID"
$vsql$;
  rec RECORD;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- 42P16: column rename/reorder/type change. CREATE OR REPLACE can't handle
  -- non-additive shape changes — must DROP CASCADE + recreate. CASCADE drops
  -- every dependent view (anything that JOINs this view in its body), so we
  -- capture each dependent's definition + grants BEFORE the drop and replay
  -- them afterward (best-effort). Without this, on a fresh-DB replay where
  -- one entity's wrapper triggers (e.g. vwAIModelTypes shape changed since
  -- baseline V202605021056), CASCADE wipes downstream views (vwAIModels)
  -- that the wrapper for this entity doesn't know how to recreate, and
  -- those views stay permanently missing.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_deps (
    schema_name TEXT,
    view_name   TEXT,
    relkind     CHAR(1),
    definition  TEXT,
    grants_sql  TEXT,
    depth       INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_deps;

  -- Every view that DROP ... CASCADE removes: direct dependents AND theirs, transitively.
  -- Capturing only direct dependents restored vwTestRuns after a vwTestSuiteRuns regen but
  -- not vwConversations / vwConversationDetails, which select from vwTestRuns — they and their
  -- CRUD functions stayed permanently missing. depth is the LONGEST path from the target, so
  -- replaying in depth order always recreates a view after every view it reads.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_dep_oids (
    view_oid OID,
    depth    INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_dep_oids;
  INSERT INTO _vw_regen_dep_oids (view_oid, depth)
  WITH RECURSIVE deps(view_oid, depth) AS (
      SELECT DISTINCT dc.oid, 1
      FROM pg_depend d
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      JOIN pg_class tc ON tc.oid = d.refobjid
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE tn.nspname = '__mj_bizappssonar'
        AND tc.relname = 'vwScoreModelAuditEvents'
        AND tc.relkind IN ('v', 'm')
        AND dc.oid <> tc.oid
    UNION
      SELECT dc.oid, deps.depth + 1
      FROM deps
      JOIN pg_depend d ON d.refobjid = deps.view_oid
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      WHERE dc.oid <> deps.view_oid
        AND deps.depth < 50
  )
  SELECT view_oid, MAX(depth) FROM deps GROUP BY view_oid;

  -- Capture dependent FUNCTIONS too. CASCADE drops every function with
  -- RETURNS SETOF <view> (the codegen-emitted spCreate/spUpdate/spDelete
  -- pattern) when the target view is dropped. Without restoring them,
  -- post-codegen CRUD validation reports those routines as missing —
  -- e.g. "MJ: Recommendation Items → missing create routine
  -- spCreateRecommendationItem" — even though the next codegen pass
  -- emits them. The restored definitions are pg_get_functiondef() output
  -- which is a complete CREATE OR REPLACE FUNCTION statement plus a
  -- trailing semicolon; replaying them verbatim recreates the function
  -- with its original body, parameter list, and return type.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_fn_deps (
    schema_name TEXT,
    fn_name     TEXT,
    fn_oid      OID,
    definition  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_fn_deps;

  -- Capture dependents. NOTES on the grants_sql build:
  --   - Resolve role name via pg_get_userbyid(oid) — returns the bare,
  --     unquoted role name (or 'unknown (OID=N)' if the oid no longer
  --     exists). pg_get_userbyid is a public catalog function available to
  --     every database user, including unprivileged accounts on managed
  --     PostgreSQL services (Amazon RDS, Azure Database for PostgreSQL,
  --     Cloud SQL) where pg_authid is restricted to the rds_superuser /
  --     azure_pg_admin / cloudsqlsuperuser group. Earlier revisions joined
  --     to pg_authid which works on self-hosted PG but fails with
  --     "permission denied for table pg_authid" on managed services.
  --   - The earlier (broken) approach cast (aclexplode).grantee::regrole::text
  --     which RETURNS the role name pre-quoted when it contains uppercase
  --     (e.g. cdp_Developer comes back already wrapped); calling quote_ident
  --     on the already-quoted string double-wrapped and the GRANT failed at
  --     replay with "role does not exist". Using
  --     pg_get_userbyid returns a bare name and lets quote_ident wrap it
  --     correctly exactly once.
  --   - PUBLIC is grantee oid 0; pg_get_userbyid(0) returns 'unknown
  --     (OID=0)' so handle the PUBLIC case explicitly and use it as the
  --     literal 'PUBLIC' rather than quote_ident on the synthetic name.
  INSERT INTO _vw_regen_deps (schema_name, view_name, relkind, definition, grants_sql, depth)
  SELECT
      dn.nspname,
      dc.relname,
      dc.relkind,
      pg_get_viewdef(dc.oid),
      (SELECT string_agg(
          'GRANT ' || g.privilege || ' ON ' || quote_ident(dn.nspname) || '.' || quote_ident(dc.relname) ||
          ' TO ' || (CASE WHEN g.grantee_oid = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee_oid)) END) || ';',
          E'
')
       FROM (
           SELECT (aclexplode(dc.relacl)).grantee AS grantee_oid,
                  (aclexplode(dc.relacl)).privilege_type AS privilege
       ) g
       WHERE g.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
      o.depth
  FROM _vw_regen_dep_oids o
  JOIN pg_class dc ON dc.oid = o.view_oid
  JOIN pg_namespace dn ON dn.oid = dc.relnamespace;

  -- Capture dependent functions. Two paths matter on PG:
  --   1. Functions whose RETURN type references the view (RETURNS SETOF
  --      <view>) — pg_depend records this as type=pg_type → pg_class.
  --   2. Functions whose body references the view (used by sql functions
  --      and by some plpgsql edge cases) — pg_depend records this as
  --      pg_proc → pg_class.
  -- pg_get_functiondef returns a complete CREATE OR REPLACE FUNCTION
  -- statement that we replay verbatim. We DO include RETURNS-only
  -- references because that's the dominant codegen pattern (sp* CRUD
  -- functions all RETURNS SETOF the matching vwX).
  -- The set is the target view plus every view captured above, because CASCADE drops the
  -- functions of each of them, not only the target's.
  INSERT INTO _vw_regen_fn_deps (schema_name, fn_name, fn_oid, definition)
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_proc pp
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE pp.prokind IN ('f', 'p')
    AND EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE (c.oid IN (SELECT view_oid FROM _vw_regen_dep_oids)
             OR c.oid = (SELECT tc.oid FROM pg_class tc
                         JOIN pg_namespace tn ON tn.oid = tc.relnamespace
                         WHERE tn.nspname = '__mj_bizappssonar'
                           AND tc.relname = 'vwScoreModelAuditEvents'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappssonar"."vwScoreModelAuditEvents" CASCADE;
  EXECUTE vsql;

  -- Replay captured dependents. Best-effort: log + continue on failure.
  -- IMPORTANT: the CREATE VIEW and the GRANTs run in SEPARATE inner BEGIN
  -- blocks. PL/pgSQL's BEGIN ... EXCEPTION creates an implicit savepoint
  -- and rolls back EVERY statement in the block on any exception. If we
  -- combined CREATE+GRANT in one block and a GRANT failed (e.g. role not
  -- present in target environment), the just-recreated VIEW would also
  -- get rolled back and stay missing — the exact failure mode this
  -- wrapper exists to prevent.
  FOR rec IN SELECT schema_name, view_name, relkind, definition, grants_sql FROM _vw_regen_deps ORDER BY depth, view_name LOOP
    BEGIN
      IF rec.relkind = 'm' THEN
        EXECUTE 'CREATE MATERIALIZED VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      ELSE
        EXECUTE 'CREATE VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent %.%: %', rec.schema_name, rec.view_name, SQLERRM;
    END;

    IF rec.grants_sql IS NOT NULL THEN
      BEGIN
        EXECUTE rec.grants_sql;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Best-effort grant restore skipped %.%: %', rec.schema_name, rec.view_name, SQLERRM;
      END;
    END IF;
  END LOOP;

  -- Replay captured dependent functions AFTER all dependent views are
  -- restored — most codegen-emitted sp* functions reference both the
  -- target view AND the dependent views in their bodies/return types.
  -- Wrapped per-function in its own savepoint so a single failure
  -- doesn't poison subsequent restores or the just-recreated target.
  FOR rec IN SELECT schema_name, fn_name, definition FROM _vw_regen_fn_deps LOOP
    BEGIN
      EXECUTE rec.definition;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent function %.%: %', rec.schema_name, rec.fn_name, SQLERRM;
    END;
  END LOOP;

  DROP TABLE _vw_regen_deps;
  DROP TABLE _vw_regen_dep_oids;
  DROP TABLE _vw_regen_fn_deps;
END $vw_regen$;
GRANT SELECT ON "__mj_bizappssonar"."vwScoreModelAuditEvents" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreModelAuditEvents" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappssonar"."vwScoreModelAuditEvents" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Model Audit Events
-- Item: spCreateScoreModelAuditEvent
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR ScoreModelAuditEvent
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateScoreModelAuditEvent'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spCreateScoreModelAuditEvent"(
    p_id UUID DEFAULT NULL,
    p_scoremodelid UUID DEFAULT NULL,
    p_entitychanged varchar(100) DEFAULT NULL,
    p_recordid_clear boolean DEFAULT false,
    p_recordid varchar(100) DEFAULT NULL,
    p_changetype varchar(20) DEFAULT NULL,
    p_beforejson_clear boolean DEFAULT false,
    p_beforejson TEXT DEFAULT NULL,
    p_afterjson_clear boolean DEFAULT false,
    p_afterjson TEXT DEFAULT NULL,
    p_changedbyuserid_clear boolean DEFAULT false,
    p_changedbyuserid UUID DEFAULT NULL,
    p_changedat TIMESTAMPTZ DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappssonar"."ScoreModelAuditEvent"
        (
            "ID",
            "ScoreModelID",
                "EntityChanged",
                "RecordID",
                "ChangeType",
                "BeforeJSON",
                "AfterJSON",
                "ChangedByUserID",
                "ChangedAt"
        )
    VALUES
        (
            v_new_id,
            p_scoremodelid,
                p_entitychanged,
                CASE WHEN p_recordid_clear = true THEN NULL ELSE COALESCE(p_recordid, NULL) END,
                p_changetype,
                CASE WHEN p_beforejson_clear = true THEN NULL ELSE COALESCE(p_beforejson, NULL) END,
                CASE WHEN p_afterjson_clear = true THEN NULL ELSE COALESCE(p_afterjson, NULL) END,
                CASE WHEN p_changedbyuserid_clear = true THEN NULL ELSE COALESCE(p_changedbyuserid, NULL) END,
                COALESCE(p_changedat, NOW() AT TIME ZONE 'UTC')
        )
    ;

    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreModelAuditEvent"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreModelAuditEvent" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spCreateScoreModelAuditEvent" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Model Audit Events
-- Item: spUpdateScoreModelAuditEvent
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR ScoreModelAuditEvent
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateScoreModelAuditEvent'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spUpdateScoreModelAuditEvent"(
    p_id UUID,
    p_scoremodelid UUID DEFAULT NULL,
    p_entitychanged varchar(100) DEFAULT NULL,
    p_recordid_clear boolean DEFAULT false,
    p_recordid varchar(100) DEFAULT NULL,
    p_changetype varchar(20) DEFAULT NULL,
    p_beforejson_clear boolean DEFAULT false,
    p_beforejson TEXT DEFAULT NULL,
    p_afterjson_clear boolean DEFAULT false,
    p_afterjson TEXT DEFAULT NULL,
    p_changedbyuserid_clear boolean DEFAULT false,
    p_changedbyuserid UUID DEFAULT NULL,
    p_changedat TIMESTAMPTZ DEFAULT NULL
) RETURNS TABLE("ID" UUID, "__mj_CreatedAt" TIMESTAMPTZ, "__mj_UpdatedAt" TIMESTAMPTZ) AS $$
#variable_conflict use_column
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappssonar"."ScoreModelAuditEvent"
    SET
        "ScoreModelID" = COALESCE(p_scoremodelid, "ScoreModelID"),
        "EntityChanged" = COALESCE(p_entitychanged, "EntityChanged"),
        "RecordID" = CASE WHEN p_recordid_clear = true THEN NULL ELSE COALESCE(p_recordid, "RecordID") END,
        "ChangeType" = COALESCE(p_changetype, "ChangeType"),
        "BeforeJSON" = CASE WHEN p_beforejson_clear = true THEN NULL ELSE COALESCE(p_beforejson, "BeforeJSON") END,
        "AfterJSON" = CASE WHEN p_afterjson_clear = true THEN NULL ELSE COALESCE(p_afterjson, "AfterJSON") END,
        "ChangedByUserID" = CASE WHEN p_changedbyuserid_clear = true THEN NULL ELSE COALESCE(p_changedbyuserid, "ChangedByUserID") END,
        "ChangedAt" = COALESCE(p_changedat, "ChangedAt")
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT "ID", "__mj_CreatedAt", "__mj_UpdatedAt" FROM "__mj_bizappssonar"."ScoreModelAuditEvent"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreModelAuditEvent" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spUpdateScoreModelAuditEvent" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ScoreModelAuditEvent table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_model_audit_event"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_score_model_audit_event" ON "__mj_bizappssonar"."ScoreModelAuditEvent";

CREATE TRIGGER "trg_update_score_model_audit_event"
BEFORE UPDATE ON "__mj_bizappssonar"."ScoreModelAuditEvent"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappssonar"."fn_trg_update_score_model_audit_event"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: MJ_BizApps_Sonar: Score Model Audit Events
-- Item: spDeleteScoreModelAuditEvent
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR ScoreModelAuditEvent
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteScoreModelAuditEvent'
               AND pronamespace = '__mj_bizappssonar'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappssonar"."spDeleteScoreModelAuditEvent"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappssonar"."ScoreModelAuditEvent"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreModelAuditEvent" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappssonar"."spDeleteScoreModelAuditEvent" TO "cdp_Integration";
