-- =============================================================================
-- V202607272000__v0.5.x_Timestamps_To_DateTimeOffset.pg.sql
-- =============================================================================
-- PostgreSQL parity counterpart for migrations/V202607272000__v0.5.x_Timestamps_To_DateTimeOffset.sql.
-- On SQL Server, this migration widened 13 datetime2 columns to datetimeoffset.
-- On PostgreSQL, B202607171700__v0.2.x_Schema_and_Tables.pg.sql already declares
-- all 13 timestamp columns as timestamp with time zone (TIMESTAMPTZ), so no DDL
-- change is required.
-- =============================================================================
SELECT 1;
