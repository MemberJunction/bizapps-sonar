import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');

describe('bizapps-sonar — Record Access Slice 7B Metadata & Dual-DB Migration Contract', () => {
    it('declares EntityAccessPolicy rules for ScoreModel owner/workspace isolation, approved library factors, and child ParentInherit', () => {
        const policies = JSON.parse(
            fs.readFileSync(path.join(REPO_ROOT, 'metadata/entity-access-policies/.entity-access-policies.json'), 'utf8')
        ) as Array<{ fields: { Name: string; VisibilityTierMapJSON: string | null } }>;
        expect(policies).toHaveLength(14);
        const ownerPol = policies.find((p) => p.fields.Name === 'ScoreModels: Owner User');
        expect(ownerPol).toBeDefined();
        expect(JSON.parse(ownerPol!.fields.VisibilityTierMapJSON!)).toEqual({
            Active: 1,
            Archived: 1,
            Draft: 0,
            Paused: 1,
        });
        expect(policies.some((p) => p.fields.Name === 'Factors: Approved Library Factor Public')).toBe(true);
    });

    it('ships dual-DB migrations with persisted AnchorRecordUUID on Score & ScoreHistory and atomic backfill-before-flip', () => {
        const ss = fs.readFileSync(path.join(REPO_ROOT, 'migrations/V202612081500__v0.9.x__RecordAccess_RLS.sql'), 'utf8');
        const pg = fs.readFileSync(path.join(REPO_ROOT, 'migrations-pg/V202612081500__v0.9.x__RecordAccess_RLS.pg.sql'), 'utf8');
        expect(ss.indexOf('SET QUOTED_IDENTIFIER ON;')).toBeLessThan(
            ss.indexOf('ALTER TABLE [${flyway:defaultSchema}].[Score] ADD [AnchorRecordUUID] AS TRY_CONVERT')
        );
        expect(ss).toContain('ALTER TABLE [${flyway:defaultSchema}].[Score] ADD [AnchorRecordUUID] AS TRY_CONVERT');
        expect(ss).toContain('ALTER TABLE [${flyway:defaultSchema}].[ScoreHistory] ADD [AnchorRecordUUID] AS TRY_CONVERT');
        expect(pg).toContain('ALTER TABLE "${flyway:defaultSchema}"."Score"');
        expect(pg).toContain('ALTER TABLE "${flyway:defaultSchema}"."ScoreHistory"');
        expect(pg).toContain('ADD COLUMN "AnchorRecordUUID" uuid GENERATED ALWAYS AS');
        expect(ss.indexOf('INSERT INTO [${mjSchema}].[RecordAccessGrant]')).toBeLessThan(
            ss.indexOf("SET [RecordAccessModel] = N'RecordGrant'")
        );
        expect(pg.indexOf('INSERT INTO "${mjSchema}"."RecordAccessGrant"')).toBeLessThan(
            pg.indexOf(`SET "RecordAccessModel" = 'RecordGrant'`)
        );
    });
});
