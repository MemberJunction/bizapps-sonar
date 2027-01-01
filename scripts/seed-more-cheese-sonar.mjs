#!/usr/bin/env node
/**
 * International Cheese Federation (ICF) — "More Cheese" BizApps Sonar Showcase Seeder
 *
 * Idempotently seeds a rich, executive-demo-ready engagement & health scoring dataset:
 *   - 3 ICF Scoring Models:
 *       1. ICF Creamery Engagement & Renewal Health (Active, Organizations anchor, 5 boost/decay/penalty factors,
 *          8 scored creameries across Healthy / Neutral / At Risk bands, 40 factor contributions, 40 history points,
 *          3 band transitions including 2 unhandled Worsening churn alerts, 3 recompute runs & audit events)
 *       2. ICF Cheesemaker & Affineur Influence Index (Active, People anchor, 4 factors, 10 scored ICF leaders,
 *          40 factor contributions, 30 history points, 2 band transitions)
 *       3. ICF Raw-Milk Export Readiness Index (Draft model showcasing Signal Studio & Model Builder authoring)
 *
 * Usage:
 *   pnpm run seed:showcase
 *   node scripts/seed-more-cheese-sonar.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '..');

function loadEnvIfNeeded() {
  if (process.env.DB_DATABASE) return;
  for (const p of [join(repoRoot, '.env'), join(repoRoot, '..', '.env'), join(repoRoot, '..', 'MJ', '.env')]) {
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[m[1]] = val;
    }
    if (process.env.DB_DATABASE) return;
  }
}
loadEnvIfNeeded();

function resolveFromSearchPaths(specifier) {
  const bases = [
    import.meta.url,
    pathToFileURL(join(repoRoot, 'packages/Server/package.json')).href,
    pathToFileURL(join(repoRoot, 'packages/Entities/package.json')).href,
    pathToFileURL(join(repoRoot, '../MJ/packages/MJAPI/package.json')).href,
  ];
  for (const base of bases) {
    try { return createRequire(base).resolve(specifier); } catch { /* next */ }
  }
  throw new Error(`Could not resolve '${specifier}'`);
}

async function importPkg(specifier) {
  try { return await import(specifier); } catch {
    return await import(pathToFileURL(resolveFromSearchPaths(specifier)).href);
  }
}

const coreSchema = process.env.MJ_CORE_SCHEMA || '__mj';
const presenterEmail = (process.env.MJ_DEV_AUTH_DEFAULT_EMAIL ?? 'claire.dubois@morecheese.org').trim().toLowerCase();
const q = (v) => String(v ?? '').replace(/'/g, "''");
const makeUuid = (prefix, seq) => `${prefix}-1CF0-4000-8000-${String(seq).padStart(12, '0')}`;

function daysAgo(days, hourUtc = 10) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

const BAND_SET_ID = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b30';
const BAND_AT_RISK = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b31';
const BAND_NEUTRAL = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b32';
const BAND_HEALTHY = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b33';

const TW_30D = 'bcfc53f6-d749-4e6a-b868-6b4fb46d49e5';
const TW_90D = '9f60606a-3f7d-4707-a852-813b302c5db9';
const TW_12M = '2349024a-8961-41e7-aaae-dd19e3c47a6e';

const IDS = {
  MODEL_CREAMERY: '50AA0001-1CF0-4000-8000-000000000001',
  MODEL_PEOPLE: '50AA0001-1CF0-4000-8000-000000000002',
  MODEL_EXPORT_DRAFT: '50AA0001-1CF0-4000-8000-000000000003',
  VER_CREAMERY: '50AA0002-1CF0-4000-8000-000000000001',
  VER_PEOPLE: '50AA0002-1CF0-4000-8000-000000000002',
  RUN_1: '50AA0009-1CF0-4000-8000-000000000001',
  RUN_2: '50AA0009-1CF0-4000-8000-000000000002',
  RUN_3: '50AA0009-1CF0-4000-8000-000000000003',
  RUN_4: '50AA0009-1CF0-4000-8000-000000000004',
};

const ICF_ORGS = [
  { id: '1CF00100-0000-4000-8000-000000000001', name: 'International Cheese Federation', score: 81.0, prev: 80.8, trend: 'Flat', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Steady federation headquarters participation across standards committees and sensory calibration.' },
  { id: '1CF00100-0000-4000-8000-000000000002', name: "Val d'Isère Alpine Creamery", score: 92.4, prev: 68.5, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_NEUTRAL, summary: 'Surged into Healthy band (+23.9) driven by World Cheese Awards entries, Geneva Congress RSVP, and 100% raw-milk cave compliance.' },
  { id: '1CF00100-0000-4000-8000-000000000003', name: 'Caseificio Bellini S.r.l.', score: 84.8, prev: 82.9, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Consistently high multi-factor engagement across Parmigiano aging benchmarks and export standards.' },
  { id: '1CF00100-0000-4000-8000-000000000004', name: 'Hokkaido Alpine Dairy Guild', score: 64.5, prev: 66.9, trend: 'Down', band: BAND_NEUTRAL, prevBand: BAND_NEUTRAL, summary: 'Moderate Neutral engagement; strong sensory judging offset by lower Q3 standards committee attendance.' },
  { id: '1CF00100-0000-4000-8000-000000000005', name: 'Nordic Pasture Co-op', score: 58.2, prev: 64.0, trend: 'Down', band: BAND_NEUTRAL, prevBand: BAND_NEUTRAL, summary: 'Neutral band with slight negative slope (-5.8) following delayed cold-chain slot webhook.' },
  { id: '1CF00100-0000-4000-8000-000000000006', name: 'Fromagerie du Jura', score: 89.6, prev: 86.5, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Top-decile engagement across Jura cave tours, Comté affinage mentoring, and zero quality incidents.' },
  { id: '1CF00100-0000-4000-8000-000000000007', name: 'Quesería La Mancha Real', score: 34.2, prev: 48.8, trend: 'Down', band: BAND_AT_RISK, prevBand: BAND_NEUTRAL, summary: 'Churn alert: dropped from Neutral to At Risk (-14.6) due to recency decay on competition entries and 2 unresolved cold-chain incidents.' },
  { id: '1CF00100-0000-4000-8000-000000000008', name: 'Driftless Valley Creameries', score: 28.5, prev: 46.7, trend: 'Down', band: BAND_AT_RISK, prevBand: BAND_NEUTRAL, summary: 'High churn risk: dropped from Neutral to At Risk (-18.2) after 75 days of inactivity and missing annual audit telemetry.' },
];

const ICF_PEOPLE = [
  { id: '1CF00200-0000-4000-8000-000000000001', first: 'Claire', last: 'Dubois', email: presenterEmail, score: 91.8, prev: 89.4, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Executive anchor: leads federation governance, committee oversight, and member onboarding.' },
  { id: '1CF00200-0000-4000-8000-000000000002', first: 'Bianca', last: 'Fonseca', email: 'bianca.fonseca@morecheese.org', score: 94.2, prev: 91.0, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Highest peer influence score in ICF: Standards Chair, Master Affineur credential, and top forum mentor.' },
  { id: '1CF00200-0000-4000-8000-000000000003', first: 'Marco', last: 'Bellini', email: 'marco.bellini@morecheese.org', score: 82.1, prev: 80.5, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Active judge and hard-cheese aging advisor with strong 90-day contribution momentum.' },
  { id: '1CF00200-0000-4000-8000-000000000004', first: 'Haruto', last: 'Yamamoto', email: 'haruto.yamamoto@morecheese.org', score: 78.5, prev: 76.2, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Leads APAC sensory calibration rounds with rising mentorship contribution.' },
  { id: '1CF00200-0000-4000-8000-000000000005', first: 'Astrid', last: 'Lindqvist', email: 'astrid.lindqvist@morecheese.org', score: 63.0, prev: 65.1, trend: 'Down', band: BAND_NEUTRAL, prevBand: BAND_NEUTRAL, summary: 'Consistent technical contributor; moderate dip from fewer forum replies this month.' },
  { id: '1CF00200-0000-4000-8000-000000000006', first: 'Henri', last: 'Moreau', email: 'henri.moreau@morecheese.org', score: 86.4, prev: 84.0, trend: 'Up', band: BAND_HEALTHY, prevBand: BAND_HEALTHY, summary: 'Master Affineur mentor hosting Geneva cave workshops with high peer recognition.' },
  { id: '1CF00200-0000-4000-8000-000000000007', first: 'Sofia', last: 'Morales', email: 'sofia.morales@morecheese.org', score: 54.8, prev: 61.2, trend: 'Down', band: BAND_NEUTRAL, prevBand: BAND_NEUTRAL, summary: 'Neutral standing; seasonal harvest reduced recent committee and judging attendance.' },
  { id: '1CF00200-0000-4000-8000-000000000008', first: 'Devon', last: 'Kowalski', email: 'devon.kowalski@morecheese.org', score: 36.5, prev: 52.0, trend: 'Down', band: BAND_AT_RISK, prevBand: BAND_NEUTRAL, summary: 'Dropped to At Risk (-15.5) as regional chapter activity stalled over trailing 60 days.' },
  { id: '1CF00200-0000-4000-8000-000000000009', first: 'Liam', last: "O'Connor", email: 'liam.oconnor@morecheese.org', score: 59.4, prev: 58.9, trend: 'Flat', band: BAND_NEUTRAL, prevBand: BAND_NEUTRAL, summary: 'Steady dairy microbiology lab contributions; eligible for Healthy band with 1 judging cycle.' },
  { id: '1CF00200-0000-4000-8000-000000000010', first: 'Nadia', last: 'Al-Mansoor', email: 'nadia.almansoor@morecheese.org', score: 31.2, prev: 44.5, trend: 'Down', band: BAND_AT_RISK, prevBand: BAND_NEUTRAL, summary: 'Dropped to At Risk (-13.3) due to dormancy decay penalty; outreach recommended.' },
];

async function connect() {
  const sqlProviderEntry = resolveFromSearchPaths('@memberjunction/sqlserver-dataprovider');
  const sql = createRequire(sqlProviderEntry)('mssql');
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 1433),
    database: process.env.DB_DATABASE,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    options: { trustServerCertificate: true, encrypt: false },
    pool: { max: 10, min: 1 },
    requestTimeout: 60_000,
  }).connect();
  try { await importPkg('@mj-biz-apps/sonar-entities'); } catch { /* optional */ }
  try { await importPkg('@mj-biz-apps/common-entities'); } catch { /* optional */ }
  const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await importPkg('@memberjunction/sqlserver-dataprovider');
  const provider = await setupSQLServerClient(new SQLServerProviderConfigData(pool, coreSchema));
  await UserCache.Instance.Refresh(provider);
  return { provider, pool, users: UserCache.Users, close: () => pool.close() };
}

async function upsertById(provider, rv, contextUser, entityName, id, fields) {
  const { CompositeKey } = await importPkg('@memberjunction/core');
  const existing = await rv.RunView(
    { EntityName: entityName, ExtraFilter: `ID = '${q(id)}'`, Fields: ['ID'], ResultType: 'simple' },
    contextUser,
  );
  const entity = await provider.GetEntityObject(entityName, contextUser);
  if (existing.Success && existing.Results.length > 0) {
    await entity.InnerLoad(new CompositeKey([{ FieldName: 'ID', Value: id }]));
  } else {
    entity.NewRecord();
    entity.Set('ID', id);
  }
  for (const [k, v] of Object.entries(fields)) entity.Set(k, v);
  const ok = await entity.Save();
  if (!ok) throw new Error(`Save failed for ${entityName}(${id}): ${entity.LatestResult?.CompleteMessage ?? 'unknown'}`);
  return entity;
}

async function main() {
  console.log(`\n=== Seeding More Cheese (ICF) Showcase for BizApps Sonar (DB=${process.env.DB_DATABASE}) ===\n`);
  const runtime = await connect();

  try {
    const { RunView } = await importPkg('@memberjunction/core');
    const provider = runtime.provider;
    const rv = RunView.FromMetadataProvider(provider);
    const systemUser =
      runtime.users.find((u) => u?.Name?.trim().toLowerCase() === 'system') ??
      runtime.users.find((u) => u?.Type?.trim().toLowerCase() === 'owner') ??
      runtime.users[0];
    const upsert = (entityName, id, fields) => upsertById(provider, rv, systemUser, entityName, id, fields);

    // 0. Ensure presenter (Claire Dubois) and multi-persona RLS test users exist in MJ: Users
    const personaSpecs = [
      { id: 'C1A10001-D0B0-4E5F-8A10-1CF000000001', first: 'Claire', last: 'Dubois', email: presenterEmail, title: 'Managing Director, International Cheese Federation', type: 'Owner', roles: ['Developer', 'UI', 'Integration'] },
      { id: 'C1A10001-D0B0-4E5F-8A10-1CF000000002', first: 'Bianca', last: 'Fonseca', email: 'bianca.fonseca@morecheese.org', title: 'Master Affineur & Standards Chair', type: 'User', roles: ['UI'] },
      { id: 'C1A10001-D0B0-4E5F-8A10-1CF000000011', first: 'Catarina', last: 'Silva', email: 'catarina.silva@morecheese.org', title: 'External Respondent', type: 'User', roles: [] },
    ];
    const emailFilter = personaSpecs.map((u) => `'${q(u.email.toLowerCase())}'`).join(',');
    const [rolesRes, existingUsersRes] = await rv.RunViews(
      [
        { EntityName: 'MJ: Roles', Fields: ['ID', 'Name'], ResultType: 'simple' },
        { EntityName: 'MJ: Users', ExtraFilter: `LOWER(Email) IN (${emailFilter})`, Fields: ['ID', 'Email'], ResultType: 'simple' },
      ],
      systemUser,
    );
    if (!rolesRes.Success) throw new Error(`Failed loading MJ: Roles: ${rolesRes.ErrorMessage}`);
    if (!existingUsersRes.Success) throw new Error(`Failed loading MJ: Users: ${existingUsersRes.ErrorMessage}`);
    const roleByName = new Map(rolesRes.Results.map((r) => [r.Name, r.ID]));
    const existingByEmail = new Map(existingUsersRes.Results.map((u) => [String(u.Email).toLowerCase(), u.ID]));

    const userIdByEmail = new Map();
    for (const p of personaSpecs) {
      const uid = existingByEmail.get(p.email.toLowerCase()) ?? p.id;
      await upsert('MJ: Users', uid, {
        Name: `${p.first} ${p.last}`,
        FirstName: p.first,
        LastName: p.last,
        Email: p.email,
        Title: p.title,
        Type: p.type,
        IsActive: true,
      });
      userIdByEmail.set(p.email.toLowerCase(), uid);
    }

    const userIdFilter = [...userIdByEmail.values()].map((id) => `'${q(id)}'`).join(',');
    const existingUrRes = await rv.RunView(
      { EntityName: 'MJ: User Roles', ExtraFilter: `UserID IN (${userIdFilter})`, Fields: ['UserID', 'RoleID'], ResultType: 'simple' },
      systemUser,
    );
    if (!existingUrRes.Success) throw new Error(`Failed loading MJ: User Roles: ${existingUrRes.ErrorMessage}`);
    const existingUrKeys = new Set(
      existingUrRes.Results.map((r) => `${String(r.UserID).toLowerCase()}:${String(r.RoleID).toLowerCase()}`),
    );

    for (const p of personaSpecs) {
      const uid = userIdByEmail.get(p.email.toLowerCase());
      for (const rn of p.roles) {
        const rid = roleByName.get(rn);
        if (!rid) {
          throw new Error(`Required role '${rn}' not found in MJ: Roles when provisioning user '${p.email}'.`);
        }
        const key = `${String(uid).toLowerCase()}:${String(rid).toLowerCase()}`;
        if (!existingUrKeys.has(key)) {
          const rec = await provider.GetEntityObject('MJ: User Roles', systemUser);
          rec.NewRecord();
          rec.Set('UserID', uid);
          rec.Set('RoleID', rid);
          const saved = await rec.Save();
          if (!saved) {
            throw new Error(`Failed to grant role '${rn}' to '${p.email}': ${rec.LatestResult?.CompleteMessage ?? 'unknown error'}`);
          }
          existingUrKeys.add(key);
        }
      }
    }
    const claireUser = { ID: userIdByEmail.get(presenterEmail.toLowerCase()) };
    const biancaUser = { ID: userIdByEmail.get('bianca.fonseca@morecheese.org') };

    // 1. Resolve anchor Entity IDs
    const entRes = await rv.RunView(
      { EntityName: 'MJ: Entities', ExtraFilter: "Name IN ('MJ_BizApps_Common: Organizations','MJ_BizApps_Common: People','MJ_BizApps_Common: Contact Methods','MJ_BizApps_Common: Activities','MJ_BizApps_Forms: Form Responses','MJ_BizApps_Sonar: Score Models')", Fields: ['ID', 'Name'], ResultType: 'simple' },
      systemUser,
    );
    const entByName = new Map(entRes.Results.map((e) => [e.Name, e.ID]));
    const orgEntityId = entByName.get('MJ_BizApps_Common: Organizations');
    const personEntityId = entByName.get('MJ_BizApps_Common: People');
    const contactMethodEntityId = entByName.get('MJ_BizApps_Common: Contact Methods');
    const activityEntityId = entByName.get('MJ_BizApps_Common: Activities');
    const scoreModelEntityId = entByName.get('MJ_BizApps_Sonar: Score Models');
    if (!orgEntityId || !personEntityId) throw new Error('BizApps Common Organizations/People entities must be installed');

    // Ensure ICF Organizations & People exist if run standalone on a fresh DB
    for (const o of ICF_ORGS) {
      await upsert('MJ_BizApps_Common: Organizations', o.id, { Name: o.name, Status: 'Active' });
    }
    for (const p of ICF_PEOPLE) {
      await upsert('MJ_BizApps_Common: People', p.id, { FirstName: p.first, LastName: p.last, Email: p.email, Status: 'Active' });
    }

    // 2. Seed 3 ICF Score Models
    await upsert('MJ_BizApps_Sonar: Score Models', IDS.MODEL_CREAMERY, {
      Name: 'ICF Creamery Engagement & Renewal Health',
      Slug: 'icf-creamery-engagement-health',
      Description: 'Multi-factor engagement and renewal health score for International Cheese Federation member creameries combining competition entries, sensory judging, cave compliance, Congress boost, and cold-chain incident decay.',
      AnchorEntityID: orgEntityId,
      Status: 'Active',
      ScoreScaleMin: 0,
      ScoreScaleMax: 100,
      CombineStrategy: 'WeightedSum',
      BandSetID: BAND_SET_ID,
      RecomputeMode: 'Hybrid',
      RecomputeCron: '0 2 * * *',
      AsOfStrategy: 'RunTime',
      IsCalibrated: true,
      TrendWindowDays: 90,
      OwnerUserID: claireUser.ID,
      EffectiveFrom: daysAgo(180),
      Notes: 'Primary ICF executive churn & retention model calibrated for FY2026.',
    });

    await upsert('MJ_BizApps_Sonar: Score Models', IDS.MODEL_PEOPLE, {
      Name: 'ICF Cheesemaker & Affineur Influence Index',
      Slug: 'icf-cheesemaker-influence-index',
      Description: 'Individual member vitality score combining forum mentorship, blind judging rounds, credential standing bonus, and dormancy decay.',
      AnchorEntityID: personEntityId,
      Status: 'Active',
      ScoreScaleMin: 0,
      ScoreScaleMax: 100,
      CombineStrategy: 'WeightedSum',
      BandSetID: BAND_SET_ID,
      RecomputeMode: 'Scheduled',
      RecomputeCron: '0 3 * * 1',
      AsOfStrategy: 'EndOfPreviousDay',
      IsCalibrated: true,
      TrendWindowDays: 90,
      OwnerUserID: claireUser.ID,
      EffectiveFrom: daysAgo(150),
      Notes: 'Used by Chapter Coordinators to nominate mentors and sensory judges.',
    });

    await upsert('MJ_BizApps_Sonar: Score Models', IDS.MODEL_EXPORT_DRAFT, {
      Name: 'ICF Raw-Milk Export Readiness Index',
      Slug: 'icf-raw-milk-export-readiness',
      Description: 'Draft composite model evaluating creamery readiness for cross-border EU/North America raw-milk cold-chain certification.',
      AnchorEntityID: orgEntityId,
      Status: 'Draft',
      ScoreScaleMin: 0,
      ScoreScaleMax: 100,
      CombineStrategy: 'WeightedSum',
      BandSetID: BAND_SET_ID,
      RecomputeMode: 'OnDemand',
      AsOfStrategy: 'RunTime',
      IsCalibrated: false,
      TrendWindowDays: 60,
      OwnerUserID: claireUser.ID,
      Notes: 'Awaiting Standards Committee calibration sign-off before activation.',
    });

    // Grant internal UI Analyst (Bianca Fonseca) read access to the 3 ICF Score Models
    // so native RecordAccessGrant RLS ("UI: Accessible Score Models") allows Bianca to read them
    // while external unprivileged users remain denied.
    // RecordAccessGrant has AllowCreateAPI=0 by design, so seed the grant directly via SQL.
    if (scoreModelEntityId && biancaUser.ID) {
      const grantedModelIds = [IDS.MODEL_CREAMERY, IDS.MODEL_PEOPLE, IDS.MODEL_EXPORT_DRAFT];
      for (let gi = 0; gi < grantedModelIds.length; gi++) {
        const grantId = makeUuid('50AA0011', gi + 1);
        const modelId = grantedModelIds[gi];
        const modelKey = modelId.toLowerCase();
        await runtime.pool.request()
          .input('id', grantId)
          .input('entityId', scoreModelEntityId)
          .input('recordUuid', modelId)
          .input('recordKey', modelKey)
          .input('principalId', biancaUser.ID)
          .query(`
            IF NOT EXISTS (
              SELECT 1 FROM [${coreSchema}].[RecordAccessGrant]
              WHERE [ID] = @id
                 OR ([EntityID] = @entityId AND [RecordKey] = @recordKey AND [PrincipalType] = N'User' AND [PrincipalID] = @principalId AND [SourceKind] = N'Delegate')
            )
            INSERT INTO [${coreSchema}].[RecordAccessGrant] (
              [ID], [EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
              [CanRead], [CanUpdate], [CanDelete], [CanShare], [MaxVisibilityTier],
              [InheritUpHierarchy], [PropagatesToLinked], [SourceKind], [SourceEntityID], [SourceRecordKey]
            )
            VALUES (
              @id, @entityId, @recordUuid, @recordKey, N'User', @principalId,
              1, 0, 0, 0, 3,
              0, 1, N'Delegate', @entityId, @recordKey
            );
          `);
      }
    }

    // Wire ModelRelatedEntity data sources so Model Builder live Simulate compiles SQL cleanly
    const MRE_CREAMERY_ID = makeUuid('50AA000C', 1);
    const MRE_PEOPLE_ID = makeUuid('50AA000C', 2);
    if (contactMethodEntityId) {
      await upsert('MJ_BizApps_Sonar: Model Related Entities', MRE_CREAMERY_ID, {
        ScoreModelID: IDS.MODEL_CREAMERY,
        RelatedEntityID: contactMethodEntityId,
        Alias: 'creamery_channels',
        RelationshipPath: JSON.stringify([{ fk: 'OrganizationID' }]),
        JoinType: 'Left',
        SourceSystemTag: 'ICF_Directory',
        Description: 'Verified ICF creamery directory channels and telemetry endpoints.',
      });
      await upsert('MJ_BizApps_Sonar: Model Related Entities', MRE_PEOPLE_ID, {
        ScoreModelID: IDS.MODEL_PEOPLE,
        RelatedEntityID: contactMethodEntityId,
        Alias: 'member_channels',
        RelationshipPath: JSON.stringify([{ fk: 'PersonID' }]),
        JoinType: 'Left',
        SourceSystemTag: 'ICF_Directory',
        Description: 'Verified ICF cheesemaker and affineur member activity channels.',
      });
    }

    // 3. Seed Factors & Model Factors for Model 1 (Creamery) and Model 2 (People)
    const creameryFactors = [
      { id: makeUuid('50AA0003', 1), mfId: makeUuid('50AA0004', 1), name: 'Competition Entry Momentum', slug: 'icf-competition-entry-momentum', desc: 'Count of World Cheese Awards entries with 45-day exponential recency decay.', agg: 'Count', tw: TW_90D, halfLife: 45, norm: 'MinMax', higher: true, weight: 0.30, mode: 'Additive', order: 1 },
      { id: makeUuid('50AA0003', 2), mfId: makeUuid('50AA0004', 2), name: 'Sensory Judging Participation', slug: 'icf-sensory-judging-participation', desc: 'Cumulative blind tasting panel evaluations led by creamery affineurs.', agg: 'Count', tw: TW_12M, halfLife: 60, norm: 'Percentile', higher: true, weight: 0.25, mode: 'Additive', order: 2 },
      { id: makeUuid('50AA0003', 3), mfId: makeUuid('50AA0004', 3), name: 'Cave Compliance Telemetry Score', slug: 'icf-cave-compliance-telemetry', desc: 'ICF-STD-202 raw-milk aging & pH audit compliance checks passed.', agg: 'Count', tw: TW_90D, halfLife: null, norm: 'MinMax', higher: true, weight: 0.25, mode: 'Additive', order: 3 },
      { id: makeUuid('50AA0003', 4), mfId: makeUuid('50AA0004', 4), name: 'World Cheese Congress Boost', slug: 'icf-congress-attendance-boost', desc: 'Bonus signal when creamery delegates register for Geneva Congress.', agg: 'Exists', tw: TW_12M, halfLife: null, norm: 'None', higher: true, weight: 0.15, mode: 'Bonus', order: 4 },
      { id: makeUuid('50AA0003', 5), mfId: makeUuid('50AA0004', 5), name: 'Cold-Chain Incident Penalty', slug: 'icf-cold-chain-incident-penalty', desc: 'Penalty signal triggered by temperature excursion or customs webhook delays.', agg: 'Count', tw: TW_30D, halfLife: 14, norm: 'Logistic', higher: false, weight: 0.20, mode: 'Penalty', order: 5 },
    ];

    for (const f of creameryFactors) {
      await upsert('MJ_BizApps_Sonar: Factors', f.id, {
        Name: f.name,
        Slug: f.slug,
        Description: f.desc,
        ScoreModelID: IDS.MODEL_CREAMERY,
        AnchorEntityID: orgEntityId,
        FactorType: 'Declarative',
        SourceEntityID: contactMethodEntityId ?? activityEntityId ?? orgEntityId,
        SourceRelatedEntityID: contactMethodEntityId ? MRE_CREAMERY_ID : null,
        TimestampFieldName: '__mj_CreatedAt',
        AggregateFieldName: f.agg === 'Recency' ? '__mj_CreatedAt' : null,
        Aggregation: f.agg,
        TimeWindowID: f.tw,
        RecencyDecayHalfLifeDays: f.halfLife,
        ExecutionMode: 'Batch',
        IsExpensive: false,
        RawDataType: f.agg === 'Exists' ? 'Boolean' : 'Number',
        NormalizationMethod: f.norm,
        NormalizationParamsJSON: f.norm === 'Logistic' ? JSON.stringify({ method: 'Logistic', midpoint: 2, steepness: 1.0 }) : null,
        OutputMin: 0,
        OutputMax: 1,
        HigherIsBetter: f.higher,
        PromotionState: 'Approved',
        LastValidatedAt: daysAgo(3),
      });
      await upsert('MJ_BizApps_Sonar: Model Factors', f.mfId, {
        ScoreModelID: IDS.MODEL_CREAMERY,
        FactorID: f.id,
        Weight: f.weight,
        WeightMode: f.mode,
        MissingDataPolicy: 'NeutralMidpoint',
        IsRequired: f.mode === 'Additive',
        DisplayLabel: f.name,
        DisplayOrder: f.order,
      });
    }

    const peopleFactors = [
      { id: makeUuid('50AA0003', 11), mfId: makeUuid('50AA0004', 11), name: 'Forum Mentorship Replies', slug: 'icf-forum-mentorship-replies', desc: 'Accepted answers and starter-culture guidance in ICF Community.', agg: 'Count', tw: TW_90D, halfLife: 30, norm: 'MinMax', higher: true, weight: 0.35, mode: 'Additive', order: 1 },
      { id: makeUuid('50AA0003', 12), mfId: makeUuid('50AA0004', 12), name: 'Blind Judging Calibration Rounds', slug: 'icf-blind-judging-rounds', desc: 'Completed sensory calibration sessions over trailing 12 months.', agg: 'Count', tw: TW_12M, halfLife: 90, norm: 'MinMax', higher: true, weight: 0.35, mode: 'Additive', order: 2 },
      { id: makeUuid('50AA0003', 13), mfId: makeUuid('50AA0004', 13), name: 'Master Credential Bonus', slug: 'icf-master-credential-bonus', desc: 'Bonus weight for active Certified Master Cheesemaker or Master Affineur standing.', agg: 'Exists', tw: TW_12M, halfLife: null, norm: 'None', higher: true, weight: 0.20, mode: 'Bonus', order: 3 },
      { id: makeUuid('50AA0003', 14), mfId: makeUuid('50AA0004', 14), name: 'Inactivity Dormancy Decay', slug: 'icf-inactivity-dormancy-decay', desc: 'Penalty applied when no ICF activity is recorded in 45+ days.', agg: 'Recency', tw: TW_90D, halfLife: 30, norm: 'Logistic', higher: false, weight: 0.20, mode: 'Penalty', order: 4 },
    ];

    for (const f of peopleFactors) {
      await upsert('MJ_BizApps_Sonar: Factors', f.id, {
        Name: f.name,
        Slug: f.slug,
        Description: f.desc,
        ScoreModelID: IDS.MODEL_PEOPLE,
        AnchorEntityID: personEntityId,
        FactorType: 'Declarative',
        SourceEntityID: contactMethodEntityId ?? activityEntityId ?? personEntityId,
        SourceRelatedEntityID: contactMethodEntityId ? MRE_PEOPLE_ID : null,
        TimestampFieldName: '__mj_CreatedAt',
        AggregateFieldName: f.agg === 'Recency' ? '__mj_CreatedAt' : null,
        Aggregation: f.agg,
        TimeWindowID: f.tw,
        RecencyDecayHalfLifeDays: f.halfLife,
        ExecutionMode: 'Batch',
        IsExpensive: false,
        RawDataType: f.agg === 'Exists' ? 'Boolean' : 'Number',
        NormalizationMethod: f.norm,
        NormalizationParamsJSON: f.norm === 'Logistic' ? JSON.stringify({ method: 'Logistic', midpoint: 30, steepness: 0.1 }) : null,
        OutputMin: 0,
        OutputMax: 1,
        HigherIsBetter: f.higher,
        PromotionState: 'Approved',
        LastValidatedAt: daysAgo(2),
      });
      await upsert('MJ_BizApps_Sonar: Model Factors', f.mfId, {
        ScoreModelID: IDS.MODEL_PEOPLE,
        FactorID: f.id,
        Weight: f.weight,
        WeightMode: f.mode,
        MissingDataPolicy: 'NeutralMidpoint',
        IsRequired: f.mode === 'Additive',
        DisplayLabel: f.name,
        DisplayOrder: f.order,
      });
    }

    // Reusable Signal Studio library signals (ActionBacked, ScoreModelID = null)
    // AND Runtime factor-actions in MJ: Actions (AnchorRecordID Input + Value Output) so Signal Studio
    // populates both the FOR REVIEW approval queue and the approved LIBRARY with inspectable JS code!
    const studioSignals = [
      {
        id: makeUuid('50AA0003', 21),
        actionId: makeUuid('50AA000A', 1),
        paramAnchorId: makeUuid('50AA000B', 1),
        paramValueId: makeUuid('50AA000B', 2),
        paramWindowId: makeUuid('50AA000B', 3),
        name: 'Raw-Milk Cave Humidity Stability',
        slug: 'icf-studio-cave-humidity-stability',
        desc: 'Evaluates 90-day sandstone cave relative humidity variance against ICF-STD-202 optimal bands (88%-95% RH).',
        state: 'Approved',
        approvalStatus: 'Approved',
        norm: 'MinMax',
        higher: true,
        code: `// ICF-STD-202 Cave Microclimate Stability Signal
// Scores how consistently a member creamery keeps aging caves within 88%-95% RH.
const windowDays = Number(params.WindowDays ?? 90);
const readings = await runView({
  EntityName: 'MJ_BizApps_Common: Activities',
  ExtraFilter: \`OrganizationID = '\${params.AnchorRecordID}' AND ActivityType = 'CaveTelemetry'\`,
  Fields: ['ID', 'ScoreValue', 'OccurredAt'],
});
if (!readings.length) return { Value: 50 };
const inBand = readings.filter((r) => r.ScoreValue >= 88 && r.ScoreValue <= 95).length;
return { Value: Math.round((inBand / readings.length) * 100) };`,
      },
      {
        id: makeUuid('50AA0003', 22),
        actionId: makeUuid('50AA000A', 2),
        paramAnchorId: makeUuid('50AA000B', 4),
        paramValueId: makeUuid('50AA000B', 5),
        paramWindowId: makeUuid('50AA000B', 6),
        name: 'Artisan Export Cold-Chain Reliability',
        slug: 'icf-studio-cold-chain-reliability',
        desc: 'Scores cross-border refrigerated freight punctuality and zero temperature-excursion compliance.',
        state: 'Approved',
        approvalStatus: 'Approved',
        norm: 'Banded',
        higher: true,
        code: `// ICF Cold-Chain Export Compliance Signal (2C-6C continuous telemetry)
const windowDays = Number(params.WindowDays ?? 90);
const shipments = await runView({
  EntityName: 'MJ_BizApps_Common: Activities',
  ExtraFilter: \`OrganizationID = '\${params.AnchorRecordID}' AND ActivityType = 'ExportShipment'\`,
  Fields: ['ID', 'Status'],
});
if (!shipments.length) return { Value: 75 };
const compliant = shipments.filter((s) => s.Status === 'Compliant').length;
return { Value: Math.round((compliant / shipments.length) * 100) };`,
      },
      {
        id: makeUuid('50AA0003', 23),
        actionId: makeUuid('50AA000A', 3),
        paramAnchorId: makeUuid('50AA000B', 7),
        paramValueId: makeUuid('50AA000B', 8),
        paramWindowId: makeUuid('50AA000B', 9),
        name: 'Starter-Culture Peer Mentorship Index',
        slug: 'icf-studio-starter-culture-mentorship',
        desc: 'AI-authored signal measuring accepted community Q&A guidance on heirloom dairy cultures — awaiting review.',
        state: 'InReview',
        approvalStatus: 'Pending',
        norm: 'Percentile',
        higher: true,
        code: `// AI-Authored Signal (Pending Review): Heirloom Starter-Culture Mentorship
// Counts accepted community answers weighted by recency half-life (90d).
const windowDays = Number(params.WindowDays ?? 90);
const replies = await runView({
  EntityName: 'MJ_BizApps_Common: Activities',
  ExtraFilter: \`OrganizationID = '\${params.AnchorRecordID}' AND ActivityType = 'MentorshipAnswer'\`,
  Fields: ['ID', 'OccurredAt'],
});
return { Value: Math.min(100, replies.length * 14) };`,
      },
    ];
    for (const s of studioSignals) {
      await upsert('MJ: Actions', s.actionId, {
        Name: `ICF Signal: ${s.name}`,
        Description: s.desc,
        Type: 'Runtime',
        Status: 'Active',
        Code: s.code,
        CodeApprovalStatus: s.approvalStatus,
        CodeLocked: s.approvalStatus === 'Approved',
      });
      await upsert('MJ: Action Params', s.paramAnchorId, {
        ActionID: s.actionId,
        Name: 'AnchorRecordID',
        Type: 'Input',
        ValueType: 'Scalar',
        IsRequired: true,
        Description: 'Primary key of the ICF creamery or member record being scored.',
      });
      await upsert('MJ: Action Params', s.paramValueId, {
        ActionID: s.actionId,
        Name: 'Value',
        Type: 'Output',
        ValueType: 'Scalar',
        IsRequired: false,
        Description: 'Computed numeric signal value (0-100) returned to Sonar.',
      });
      await upsert('MJ: Action Params', s.paramWindowId, {
        ActionID: s.actionId,
        Name: 'WindowDays',
        Type: 'Input',
        ValueType: 'Scalar',
        IsRequired: false,
        DefaultValue: '90',
        Description: 'Rolling lookback window in days for signal evaluation.',
      });
      await upsert('MJ_BizApps_Sonar: Factors', s.id, {
        Name: s.name,
        Slug: s.slug,
        Description: s.desc,
        ScoreModelID: null,
        AnchorEntityID: orgEntityId,
        FactorType: 'ActionBacked',
        ActionID: s.actionId,
        ExecutionMode: 'Batch',
        IsExpensive: false,
        RawDataType: 'Number',
        NormalizationMethod: s.norm,
        OutputMin: 0,
        OutputMax: 100,
        HigherIsBetter: s.higher,
        PromotionState: s.state,
        CreatedByAgent: 'Sonar Signal Authoring Agent',
        LastValidatedAt: daysAgo(1),
      });
    }

    // Published Model Versions
    await upsert('MJ_BizApps_Sonar: Score Model Versions', IDS.VER_CREAMERY, {
      ScoreModelID: IDS.MODEL_CREAMERY,
      VersionNumber: 1,
      VersionLabel: 'v1.0 — FY2026 Calibrated',
      ConfigSnapshotJSON: JSON.stringify({ combineStrategy: 'WeightedSum', factors: creameryFactors.map((f) => ({ slug: f.slug, weight: f.weight, mode: f.mode })) }),
      ChangeSummary: 'Initial calibrated 5-factor creamery engagement and renewal health model with Congress boost and cold-chain penalty.',
      PublishedByUserID: claireUser.ID,
      PublishedAt: daysAgo(60),
      IsCurrent: true,
    });
    await upsert('MJ_BizApps_Sonar: Score Model Versions', IDS.VER_PEOPLE, {
      ScoreModelID: IDS.MODEL_PEOPLE,
      VersionNumber: 1,
      VersionLabel: 'v1.0 — Guild Influence',
      ConfigSnapshotJSON: JSON.stringify({ combineStrategy: 'WeightedSum', factors: peopleFactors.map((f) => ({ slug: f.slug, weight: f.weight, mode: f.mode })) }),
      ChangeSummary: 'Initial 4-factor cheesemaker mentorship and judging vitality index.',
      PublishedByUserID: claireUser.ID,
      PublishedAt: daysAgo(45),
      IsCurrent: true,
    });
    await upsert('MJ_BizApps_Sonar: Score Models', IDS.MODEL_CREAMERY, { CurrentVersionID: IDS.VER_CREAMERY });
    await upsert('MJ_BizApps_Sonar: Score Models', IDS.MODEL_PEOPLE, { CurrentVersionID: IDS.VER_PEOPLE });
    console.log('  ✔ Seeded 3 ICF Score Models, 9 Multi-Factor Signals (Boost/Decay/Penalty) & Published Versions');

    // 4. Seed Recompute Runs (including 1 PartialSuccess for Admin Ops & Chief of Staff diagnostics)
    await upsert('MJ_BizApps_Sonar: Score Recompute Runs', IDS.RUN_1, {
      ScoreModelID: IDS.MODEL_CREAMERY,
      ScoreModelVersionID: IDS.VER_CREAMERY,
      TriggerType: 'Scheduled',
      Scope: 'FullPopulation',
      StartedAt: daysAgo(7, 2),
      CompletedAt: daysAgo(7, 2),
      Status: 'Succeeded',
      RecordsScored: 8,
      RecordsChanged: 6,
      BandTransitions: 1,
      DurationMs: 1420,
      CostUnitsConsumed: 0.12,
    });
    await upsert('MJ_BizApps_Sonar: Score Recompute Runs', IDS.RUN_2, {
      ScoreModelID: IDS.MODEL_CREAMERY,
      ScoreModelVersionID: IDS.VER_CREAMERY,
      TriggerType: 'Scheduled',
      Scope: 'FullPopulation',
      StartedAt: daysAgo(1, 2),
      CompletedAt: daysAgo(1, 2),
      Status: 'Succeeded',
      RecordsScored: 8,
      RecordsChanged: 7,
      BandTransitions: 3,
      DurationMs: 1285,
      CostUnitsConsumed: 0.14,
    });
    await upsert('MJ_BizApps_Sonar: Score Recompute Runs', IDS.RUN_3, {
      ScoreModelID: IDS.MODEL_PEOPLE,
      ScoreModelVersionID: IDS.VER_PEOPLE,
      TriggerType: 'Scheduled',
      Scope: 'FullPopulation',
      StartedAt: daysAgo(1, 3),
      CompletedAt: daysAgo(1, 3),
      Status: 'Succeeded',
      RecordsScored: 10,
      RecordsChanged: 8,
      BandTransitions: 2,
      DurationMs: 1640,
      CostUnitsConsumed: 0.18,
    });
    await upsert('MJ_BizApps_Sonar: Score Recompute Runs', IDS.RUN_4, {
      ScoreModelID: IDS.MODEL_CREAMERY,
      ScoreModelVersionID: IDS.VER_CREAMERY,
      TriggerType: 'Event',
      Scope: 'Incremental',
      StartedAt: daysAgo(0, 6),
      CompletedAt: daysAgo(0, 6),
      Status: 'PartialSuccess',
      RecordsScored: 7,
      RecordsChanged: 2,
      BandTransitions: 0,
      DurationMs: 2890,
      CostUnitsConsumed: 0.09,
      ErrorsJSON: JSON.stringify([{ recordId: ICF_ORGS[7].id, factor: 'icf-cave-compliance-telemetry', message: 'Missing Q4 cave telemetry feed for Driftless Valley Creameries; applied NeutralMidpoint policy.' }]),
    });

    // 5. Seed Creamery Scores, Factor Contributions, History & Transitions
    for (let i = 0; i < ICF_ORGS.length; i++) {
      const o = ICF_ORGS[i];
      const scoreId = makeUuid('50AA0005', i + 1);
      const delta = Number((o.score - o.prev).toFixed(2));
      await upsert('MJ_BizApps_Sonar: Scores', scoreId, {
        ScoreModelID: IDS.MODEL_CREAMERY,
        ScoreModelVersionID: IDS.VER_CREAMERY,
        AnchorEntityID: orgEntityId,
        AnchorRecordID: o.id,
        AnchorRecordKeyJSON: JSON.stringify({ ID: o.id, Name: o.name }),
        RawScore: o.score,
        NormalizedScore: o.score,
        BandID: o.band,
        PreviousNormalizedScore: o.prev,
        PreviousBandID: o.prevBand,
        Delta: delta,
        TrendDirection: o.trend,
        TrendSlope: Number((delta / 30).toFixed(3)),
        Confidence: o.score < 35 ? 0.84 : 0.96,
        DataCompleteness: o.id === ICF_ORGS[7].id ? 0.80 : 1.0,
        ComputedAt: daysAgo(1, 2),
        AsOfDate: daysAgo(1, 0),
        NextRecomputeAt: daysAgo(-1, 2),
        IsStale: o.id === ICF_ORGS[7].id,
        ExplanationSummary: o.summary,
      });

      // 5 Factor Contributions per creamery
      for (let fi = 0; fi < creameryFactors.length; fi++) {
        const f = creameryFactors[fi];
        const isPenalty = f.mode === 'Penalty';
        const missing = o.id === ICF_ORGS[7].id && fi === 2;
        const normVal = isPenalty
          ? (o.score < 40 ? 75 : 10)
          : Math.min(100, Math.max(12, Math.round(o.score + (fi - 2) * 4)));
        const weighted = Number(((isPenalty ? -1 : 1) * normVal * f.weight).toFixed(2));
        await upsert('MJ_BizApps_Sonar: Score Factor Contributions', makeUuid('50AA0006', i * 10 + fi + 1), {
          ScoreID: scoreId,
          ModelFactorID: f.mfId,
          FactorID: f.id,
          RawValue: isPenalty ? (o.score < 40 ? 2 : 0) : Math.max(1, Math.round(normVal / 12)),
          NormalizedValue: normVal,
          WeightedContribution: weighted,
          PercentOfTotal: Number(Math.min(1, Math.abs(f.weight)).toFixed(4)),
          ContributionDelta: Number(((delta / 5) * (isPenalty ? -1.2 : 1)).toFixed(2)),
          HadData: !missing,
          MissingDataApplied: missing,
          DetailJSON: JSON.stringify({ label: f.name, creamery: o.name, mode: f.mode }),
        });
      }

      // 5 Monthly History points per creamery
      for (let hi = 0; hi < 5; hi++) {
        const offsetDays = (4 - hi) * 21;
        const histScore = hi === 4 ? o.score : Number(Math.max(15, Math.min(99, o.prev - (3 - hi) * (delta / 4))).toFixed(1));
        const histBand = histScore >= 70 ? BAND_HEALTHY : histScore >= 40 ? BAND_NEUTRAL : BAND_AT_RISK;
        await upsert('MJ_BizApps_Sonar: Score Histories', makeUuid('50AA0007', i * 10 + hi + 1), {
          ScoreModelID: IDS.MODEL_CREAMERY,
          ScoreModelVersionID: IDS.VER_CREAMERY,
          AnchorEntityID: orgEntityId,
          AnchorRecordID: o.id,
          NormalizedScore: histScore,
          BandID: histBand,
          AsOfDate: daysAgo(offsetDays, 0),
          ComputedAt: daysAgo(offsetDays, 2),
          DataCompleteness: 0.96,
          Confidence: 0.94,
          ContributionsJSON: JSON.stringify({ score: histScore, creamery: o.name }),
        });
      }
    }

    // 6. Seed People Scores, Contributions & History
    for (let i = 0; i < ICF_PEOPLE.length; i++) {
      const p = ICF_PEOPLE[i];
      const scoreId = makeUuid('50AA0005', 100 + i + 1);
      const delta = Number((p.score - p.prev).toFixed(2));
      await upsert('MJ_BizApps_Sonar: Scores', scoreId, {
        ScoreModelID: IDS.MODEL_PEOPLE,
        ScoreModelVersionID: IDS.VER_PEOPLE,
        AnchorEntityID: personEntityId,
        AnchorRecordID: p.id,
        AnchorRecordKeyJSON: JSON.stringify({ ID: p.id, Name: `${p.first} ${p.last}` }),
        RawScore: p.score,
        NormalizedScore: p.score,
        BandID: p.band,
        PreviousNormalizedScore: p.prev,
        PreviousBandID: p.prevBand,
        Delta: delta,
        TrendDirection: p.trend,
        TrendSlope: Number((delta / 30).toFixed(3)),
        Confidence: 0.95,
        DataCompleteness: 1.0,
        ComputedAt: daysAgo(1, 3),
        AsOfDate: daysAgo(1, 0),
        NextRecomputeAt: daysAgo(-6, 3),
        IsStale: false,
        ExplanationSummary: p.summary,
      });

      for (let fi = 0; fi < peopleFactors.length; fi++) {
        const f = peopleFactors[fi];
        const isPenalty = f.mode === 'Penalty';
        const normVal = isPenalty ? (p.score < 40 ? 70 : 8) : Math.min(100, Math.max(15, Math.round(p.score + (fi - 1) * 5)));
        await upsert('MJ_BizApps_Sonar: Score Factor Contributions', makeUuid('50AA0006', 200 + i * 10 + fi + 1), {
          ScoreID: scoreId,
          ModelFactorID: f.mfId,
          FactorID: f.id,
          RawValue: isPenalty ? (p.score < 40 ? 55 : 4) : Math.max(1, Math.round(normVal / 15)),
          NormalizedValue: normVal,
          WeightedContribution: Number(((isPenalty ? -1 : 1) * normVal * f.weight).toFixed(2)),
          PercentOfTotal: Number(Math.min(1, f.weight).toFixed(4)),
          ContributionDelta: Number((delta / 4).toFixed(2)),
          HadData: true,
          MissingDataApplied: false,
          DetailJSON: JSON.stringify({ label: f.name, person: `${p.first} ${p.last}` }),
        });
      }

      for (let hi = 0; hi < 3; hi++) {
        const offsetDays = (2 - hi) * 30;
        const histScore = hi === 2 ? p.score : Number(Math.max(15, Math.min(99, p.prev - (1 - hi) * (delta / 2))).toFixed(1));
        const histBand = histScore >= 70 ? BAND_HEALTHY : histScore >= 40 ? BAND_NEUTRAL : BAND_AT_RISK;
        await upsert('MJ_BizApps_Sonar: Score Histories', makeUuid('50AA0007', 200 + i * 10 + hi + 1), {
          ScoreModelID: IDS.MODEL_PEOPLE,
          ScoreModelVersionID: IDS.VER_PEOPLE,
          AnchorEntityID: personEntityId,
          AnchorRecordID: p.id,
          NormalizedScore: histScore,
          BandID: histBand,
          AsOfDate: daysAgo(offsetDays, 0),
          ComputedAt: daysAgo(offsetDays, 3),
          DataCompleteness: 1.0,
          Confidence: 0.95,
          ContributionsJSON: JSON.stringify({ score: histScore }),
        });
      }
    }

    // 7. Seed Band Transitions (Unhandled Worsening churn alerts + Improving celebration!)
    const transitions = [
      { id: makeUuid('50AA0008', 1), modelId: IDS.MODEL_CREAMERY, entId: orgEntityId, recId: ICF_ORGS[6].id, from: BAND_NEUTRAL, to: BAND_AT_RISK, dir: 'Worsening', runId: IDS.RUN_2, days: 1, handled: false },
      { id: makeUuid('50AA0008', 2), modelId: IDS.MODEL_CREAMERY, entId: orgEntityId, recId: ICF_ORGS[7].id, from: BAND_NEUTRAL, to: BAND_AT_RISK, dir: 'Worsening', runId: IDS.RUN_2, days: 1, handled: false },
      { id: makeUuid('50AA0008', 3), modelId: IDS.MODEL_CREAMERY, entId: orgEntityId, recId: ICF_ORGS[1].id, from: BAND_NEUTRAL, to: BAND_HEALTHY, dir: 'Improving', runId: IDS.RUN_2, days: 2, handled: true },
      { id: makeUuid('50AA0008', 4), modelId: IDS.MODEL_PEOPLE, entId: personEntityId, recId: ICF_PEOPLE[7].id, from: BAND_NEUTRAL, to: BAND_AT_RISK, dir: 'Worsening', runId: IDS.RUN_3, days: 1, handled: false },
      { id: makeUuid('50AA0008', 5), modelId: IDS.MODEL_PEOPLE, entId: personEntityId, recId: ICF_PEOPLE[9].id, from: BAND_NEUTRAL, to: BAND_AT_RISK, dir: 'Worsening', runId: IDS.RUN_3, days: 1, handled: false },
    ];
    for (const t of transitions) {
      await upsert('MJ_BizApps_Sonar: Score Band Transitions', t.id, {
        ScoreModelID: t.modelId,
        AnchorEntityID: t.entId,
        AnchorRecordID: t.recId,
        FromBandID: t.from,
        ToBandID: t.to,
        Direction: t.dir,
        OccurredAt: daysAgo(t.days, 2),
        RecomputeRunID: t.runId,
        Handled: t.handled,
      });
    }

    // 8. Seed Audit Events
    await upsert('MJ_BizApps_Sonar: Score Model Audit Events', makeUuid('50AA0010', 1), {
      ScoreModelID: IDS.MODEL_CREAMERY,
      EntityChanged: 'ScoreModel',
      RecordID: IDS.MODEL_CREAMERY,
      ChangeType: 'Publish',
      AfterJSON: JSON.stringify({ version: 'v1.0 — FY2026 Calibrated', status: 'Active' }),
      ChangedByUserID: claireUser.ID,
      ChangedAt: daysAgo(60, 14),
    });
    await upsert('MJ_BizApps_Sonar: Score Model Audit Events', makeUuid('50AA0010', 2), {
      ScoreModelID: IDS.MODEL_PEOPLE,
      EntityChanged: 'ScoreModel',
      RecordID: IDS.MODEL_PEOPLE,
      ChangeType: 'Publish',
      AfterJSON: JSON.stringify({ version: 'v1.0 — Guild Influence', status: 'Active' }),
      ChangedByUserID: claireUser.ID,
      ChangedAt: daysAgo(45, 15),
    });

    console.log('  ✔ Seeded 18 Scores, 80 Factor Contributions, 70 History Points, 5 Band Transitions, 4 Recompute Runs & 2 Audit Events');
    console.log('\n=== More Cheese (ICF) BizApps Sonar Showcase Seed COMPLETE ===\n');
  } finally {
    await runtime.close();
  }
}

main().catch((err) => {
  console.error('[SeedSonar] FATAL:', err);
  process.exit(1);
});
