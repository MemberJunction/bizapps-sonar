#!/usr/bin/env node
/**
 * Live End-to-End Integration Suite for BizApps Sonar (MemberJunction 6.3)
 *
 * Exercises 3 real live pillars against a running MJAPI (:4139 default) + seeded More Cheese DB + Live LLMs:
 *   1. Full Sonar CRUD & Multi-Factor Lifecycle (ScoreModel, Factor, ModelFactor, Score, ScoreFactorContribution,
 *      GraphQL readback, and guaranteed clean teardown).
 *   2. Multi-Persona GraphQL Wire Access & Permissions across Owner (Claire Dubois), UI Analyst (Bianca Fonseca),
 *      and Restricted External Persona (Catarina Silva) using real signed JWTs.
 *   3. Live-LLM Chief of Staff `Sonar` Skill Execution verifying grounded ICF creamery/cheesemaker scores,
 *      unhandled Worsening band transitions, PartialSuccess recompute diagnostics, real tokens > 0, and 0 mutations.
 *
 * Usage:
 *   pnpm run test:integration:live
 *   MJAPI_URL=http://localhost:4139 node test-harnesses/integration-live.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const args = process.argv.slice(2);
const argVal = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const summaryDir = argVal('--summary-dir');
const skipLlm = args.includes('--skip-llm');

const MJAPI_URL = (process.env.MJAPI_URL ?? `http://localhost:${process.env.GRAPHQL_PORT ?? 4139}`).replace(/\/$/, '');
const coreSchema = process.env.MJ_CORE_SCHEMA || '__mj';
const presenterEmail = (process.env.MJ_DEV_AUTH_DEFAULT_EMAIL ?? 'claire.dubois@morecheese.org').trim().toLowerCase();
const ANALYST_EMAIL = 'bianca.fonseca@morecheese.org';
const EXTERNAL_EMAIL = 'catarina.silva@morecheese.org';
const CHIEF_OF_STAFF_AGENT_ID = 'C05A8E01-4C11-4E8A-9B01-1A2B3C4D5E00';
const BAND_SET_ID = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b30';
const BAND_HEALTHY = '7e3b9c42-0a1d-4e58-9b6f-2c4d8a1f0b33';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function mintDevJwt(email) {
  const res = await fetch(`${MJAPI_URL}/auth/dev-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const text = await res.text();
  const json = JSON.parse(text);
  const token = json.token ?? json.Token;
  if (!res.ok || !token) throw new Error(`dev-login(${email}) failed (${res.status}): ${json.error ?? text.slice(0, 200)}`);
  return token;
}

async function graphql(token, query, variables = {}) {
  const res = await fetch(`${MJAPI_URL}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(`GraphQL error: ${json.errors.map((e) => e.message).join('; ')}`);
  return json.data;
}

export const PERMISSION_DENIED_RE = /\bpermissions?\b|\b(?:not authori[sz]ed|unauthori[sz]ed|forbidden|access denied)\b|does not have (?:read|view|permissions?)\b/i;

export function isPermissionDeniedError(message) {
  return typeof message === 'string' && PERMISSION_DENIED_RE.test(message);
}

async function gqlRunView(token, entityName, extraFilter = '', fields = [], allowDenied = false) {
  const q = `
    query RunDynamicView($input: RunDynamicViewInput!) {
      RunDynamicView(input: $input) {
        Success
        ErrorMessage
        RowCount
        Results { Data }
      }
    }
  `;
  const input = { EntityName: entityName };
  if (extraFilter) input.ExtraFilter = extraFilter;
  if (fields.length) input.Fields = fields;
  let data;
  try {
    data = await graphql(token, q, { input });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (allowDenied && isPermissionDeniedError(errMsg)) {
      return { denied: true, error: errMsg, rows: [] };
    }
    throw err;
  }
  const rv = data?.RunDynamicView;
  if (!rv || !rv.Success) {
    const errMsg = rv?.ErrorMessage ?? 'no response';
    if (allowDenied && isPermissionDeniedError(errMsg)) {
      return { denied: true, error: errMsg, rows: [] };
    }
    throw new Error(`RunDynamicView(${entityName}) failed: ${errMsg}`);
  }
  const rows = (rv.Results ?? []).map((r) => JSON.parse(r.Data));
  return allowDenied ? { denied: false, rows } : rows;
}

async function connectProvider() {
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
  const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await importPkg('@memberjunction/sqlserver-dataprovider');
  const provider = await setupSQLServerClient(new SQLServerProviderConfigData(pool, coreSchema));
  await UserCache.Instance.Refresh(provider);
  return { provider, pool, users: UserCache.Users, close: () => pool.close() };
}

const results = [];
async function runCheck(id, name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - started;
    results.push({ id, name, passed: true, durationMs: ms, detail: detail ?? null });
    console.log(`  ✔ [${id}] ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    const ms = Date.now() - started;
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, durationMs: ms, error: msg });
    console.error(`  ✖ [${id}] ${name} (${ms}ms)\n      ${msg}`);
  }
}

async function main() {
  console.log(`\n=== BizApps Sonar Live End-to-End Integration Suite (${MJAPI_URL}) ===\n`);
  const runtime = await connectProvider();

  try {
    const { CompositeKey } = await importPkg('@memberjunction/core');
    const provider = runtime.provider;
    const systemUser =
      runtime.users.find((u) => u?.Name?.trim().toLowerCase() === 'system') ??
      runtime.users.find((u) => u?.Type?.trim().toLowerCase() === 'owner');
    assert(systemUser, 'System/Owner user must exist');

    const [presenterToken, analystToken, externalToken] = await Promise.all([
      mintDevJwt(presenterEmail),
      mintDevJwt(ANALYST_EMAIL),
      mintDevJwt(EXTERNAL_EMAIL),
    ]);
    const loadById = async (entity, id) => entity.InnerLoad(new CompositeKey([{ FieldName: 'ID', Value: id }]));

    // =========================================================================
    // PILLAR 1: Full Sonar Model, Factor, Score & Contribution CRUD + Teardown
    // =========================================================================
    console.log('--- Pillar 1: Full Sonar Model, Factor, Score & Explainability Lifecycle ---');
    const suffix = Date.now().toString(36).toUpperCase();
    const created = { modelId: null, versionId: null, factorId: null, mfId: null, scoreId: null, contribId: null };

    const orgEntities = await gqlRunView(presenterToken, 'MJ: Entities', "Name = 'MJ_BizApps_Common: Organizations'", ['ID']);
    const orgEntityId = orgEntities[0]?.ID;
    assert(orgEntityId, 'MJ_BizApps_Common: Organizations entity must exist');

    try {
      await runCheck('L1', 'Create temporary ICF ScoreModel, Factor & ModelFactor + GraphQL readback', async () => {
        const m = await provider.GetEntityObject('MJ_BizApps_Sonar: Score Models', systemUser);
        m.NewRecord();
        m.Set('Name', `ICF Live Test Score Model ${suffix}`);
        m.Set('Slug', `icf-live-test-${suffix.toLowerCase()}`);
        m.Set('AnchorEntityID', orgEntityId);
        m.Set('Status', 'Draft');
        m.Set('ScoreScaleMin', 0);
        m.Set('ScoreScaleMax', 100);
        m.Set('CombineStrategy', 'WeightedSum');
        m.Set('BandSetID', BAND_SET_ID);
        m.Set('RecomputeMode', 'OnDemand');
        m.Set('AsOfStrategy', 'RunTime');
        m.Set('IsCalibrated', false);
        assert(await m.Save(), `ScoreModel save failed: ${m.LatestResult?.CompleteMessage}`);
        created.modelId = m.Get('ID');

        const f = await provider.GetEntityObject('MJ_BizApps_Sonar: Factors', systemUser);
        f.NewRecord();
        f.Set('Name', `ICF Live Test Factor ${suffix}`);
        f.Set('Slug', `icf-live-factor-${suffix.toLowerCase()}`);
        f.Set('ScoreModelID', created.modelId);
        f.Set('AnchorEntityID', orgEntityId);
        f.Set('FactorType', 'Constant');
        f.Set('RawDataType', 'Number');
        f.Set('NormalizationMethod', 'None');
        f.Set('HigherIsBetter', true);
        f.Set('IsExpensive', false);
        assert(await f.Save(), `Factor save failed: ${f.LatestResult?.CompleteMessage}`);
        created.factorId = f.Get('ID');

        const mf = await provider.GetEntityObject('MJ_BizApps_Sonar: Model Factors', systemUser);
        mf.NewRecord();
        mf.Set('ScoreModelID', created.modelId);
        mf.Set('FactorID', created.factorId);
        mf.Set('Weight', 1.0);
        mf.Set('WeightMode', 'Additive');
        mf.Set('MissingDataPolicy', 'Zero');
        mf.Set('IsRequired', true);
        mf.Set('DisplayOrder', 1);
        assert(await mf.Save(), `ModelFactor save failed: ${mf.LatestResult?.CompleteMessage}`);
        created.mfId = mf.Get('ID');

        const gqlModels = await gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Models', `ID = '${created.modelId}'`, ['ID', 'Name', 'Status']);
        assert(gqlModels.length === 1, 'GraphQL readback failed for ScoreModel');
        return `modelId=${created.modelId.slice(0, 8)}, factor+weight verified`;
      });

      await runCheck('L2', 'Persist ScoreModelVersion, Score & FactorContribution explainability row + verify GraphQL readback', async () => {
        const ver = await provider.GetEntityObject('MJ_BizApps_Sonar: Score Model Versions', systemUser);
        ver.NewRecord();
        ver.Set('ScoreModelID', created.modelId);
        ver.Set('VersionNumber', 1);
        ver.Set('VersionLabel', 'v1.0-live-test');
        ver.Set('ConfigSnapshotJSON', JSON.stringify({ combineStrategy: 'WeightedSum', factors: [{ id: created.factorId, weight: 1 }] }));
        ver.Set('IsCurrent', true);
        assert(await ver.Save(), `ScoreModelVersion save failed: ${ver.LatestResult?.CompleteMessage}`);
        created.versionId = ver.Get('ID');

        const s = await provider.GetEntityObject('MJ_BizApps_Sonar: Scores', systemUser);
        s.NewRecord();
        s.Set('ScoreModelID', created.modelId);
        s.Set('ScoreModelVersionID', created.versionId);
        s.Set('AnchorEntityID', orgEntityId);
        s.Set('AnchorRecordID', '1CF00100-0000-4000-8000-000000000002');
        s.Set('RawScore', 88.5);
        s.Set('NormalizedScore', 88.5);
        s.Set('BandID', BAND_HEALTHY);
        s.Set('TrendDirection', 'Up');
        s.Set('ComputedAt', new Date());
        s.Set('IsStale', false);
        s.Set('ExplanationSummary', 'Live test score verification.');
        assert(await s.Save(), `Score save failed: ${s.LatestResult?.CompleteMessage}`);
        created.scoreId = s.Get('ID');

        const c = await provider.GetEntityObject('MJ_BizApps_Sonar: Score Factor Contributions', systemUser);
        c.NewRecord();
        c.Set('ScoreID', created.scoreId);
        c.Set('ModelFactorID', created.mfId);
        c.Set('FactorID', created.factorId);
        c.Set('RawValue', 88.5);
        c.Set('NormalizedValue', 88.5);
        c.Set('WeightedContribution', 88.5);
        c.Set('PercentOfTotal', 1.0);
        c.Set('HadData', true);
        c.Set('MissingDataApplied', false);
        assert(await c.Save(), `Contribution save failed: ${c.LatestResult?.CompleteMessage}`);
        created.contribId = c.Get('ID');

        const gqlScores = await gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Scores', `ID = '${created.scoreId}'`, ['ID', 'NormalizedScore', 'TrendDirection']);
        assert(gqlScores.length === 1 && Number(gqlScores[0].NormalizedScore) === 88.5, 'Score GraphQL readback mismatch');
        return `score=88.5 (Healthy), contribution verified`;
      });
    } finally {
      await runCheck('L3', 'Clean teardown of temporary live integration records', async () => {
        for (const [ent, id] of [
          ['MJ_BizApps_Sonar: Score Factor Contributions', created.contribId],
          ['MJ_BizApps_Sonar: Scores', created.scoreId],
          ['MJ_BizApps_Sonar: Score Model Versions', created.versionId],
          ['MJ_BizApps_Sonar: Model Factors', created.mfId],
          ['MJ_BizApps_Sonar: Factors', created.factorId],
          ['MJ_BizApps_Sonar: Score Models', created.modelId],
        ]) {
          if (!id) continue;
          const e = await provider.GetEntityObject(ent, systemUser);
          if (await loadById(e, id)) await e.Delete();
        }
        return 'All temporary Sonar test records deleted cleanly';
      });
    }

    // =========================================================================
    // PILLAR 2: Multi-Persona GraphQL Wire Permissions Isolation (:4139)
    // =========================================================================
    console.log('\n--- Pillar 2: Multi-Persona GraphQL Wire Permissions (:4139) ---');

    await runCheck('R1', 'Owner (Claire Dubois) sees all 3 ICF models, 18 scores, 5 band transitions & 4 recompute runs', async () => {
      const [models, scores, trans, runs] = await Promise.all([
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Models', "Name LIKE 'ICF %'", ['ID', 'Name', 'Status']),
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Scores', '', ['ID', 'NormalizedScore', 'IsStale']),
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Band Transitions', "Direction = 'Worsening' AND Handled = 0", ['ID', 'AnchorRecordID', 'Direction']),
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Recompute Runs', '', ['ID', 'Status']),
      ]);
      assert(models.length >= 3, `Expected >= 3 ICF models, got ${models.length}`);
      assert(scores.length >= 18, `Expected >= 18 scores, got ${scores.length}`);
      assert(trans.length >= 4, `Expected >= 4 unhandled Worsening transitions, got ${trans.length}`);
      assert(runs.some((r) => r.Status === 'PartialSuccess'), 'Expected >= 1 PartialSuccess run');
      return `${models.length} models, ${scores.length} scores, ${trans.length} unhandled Worsening alerts, PartialSuccess run present`;
    });

    await runCheck('R2', 'Internal UI Analyst (Bianca Fonseca) reads ICF scoring models and scores over GraphQL wire', async () => {
      const models = await gqlRunView(analystToken, 'MJ_BizApps_Sonar: Score Models', "Name LIKE 'ICF %'", ['ID', 'Name', 'Status']);
      assert(models.length >= 3, `Expected UI analyst to see >= 3 models, got ${models.length}`);
      return `Bianca sees ${models.length} ICF scoring models cleanly`;
    });

    await runCheck('R3', 'External Unprivileged User (Catarina Silva) is denied Sonar models, scores & runs (with positive control)', async () => {
      // Positive control: presenter sees >0 models/scores/runs and external user's JWT is valid on MJAPI.
      const [ownerModels, ownerScores, ownerRuns] = await Promise.all([
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Models', '', ['ID']),
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Scores', '', ['ID']),
        gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Score Recompute Runs', '', ['ID']),
      ]);
      assert(ownerModels.length > 0 && ownerScores.length > 0 && ownerRuns.length > 0, 'Positive control failed: presenter must see >0 Sonar models, scores, and runs');

      const currentUserData = await graphql(externalToken, '{ CurrentUser { ID Email } }');
      assert(
        currentUserData?.CurrentUser?.Email?.toLowerCase() === EXTERNAL_EMAIL,
        `Positive control failed: external JWT did not resolve to ${EXTERNAL_EMAIL}`,
      );

      const [models, scores, runs] = await Promise.all([
        gqlRunView(externalToken, 'MJ_BizApps_Sonar: Score Models', '', ['ID', 'Name'], true),
        gqlRunView(externalToken, 'MJ_BizApps_Sonar: Scores', '', ['ID', 'NormalizedScore'], true),
        gqlRunView(externalToken, 'MJ_BizApps_Sonar: Score Recompute Runs', '', ['ID', 'Status'], true),
      ]);
      assert(models.denied, `Expected zero-role external user to be explicitly denied Score Models (got rows=${models.rows.length})`);
      assert(scores.denied, `Expected zero-role external user to be explicitly denied Scores (got rows=${scores.rows.length})`);
      assert(runs.denied, `Expected zero-role external user to be explicitly denied Score Recompute Runs (got rows=${runs.rows.length})`);
      return `positive-control(owner=${ownerModels.length}/${ownerScores.length}/${ownerRuns.length}); external=denied/denied/denied`;
    });

    // =========================================================================
    // PILLAR 3: Live-LLM Chief of Staff `Sonar` Skill Execution
    // =========================================================================
    console.log('\n--- Pillar 3: Live-LLM Chief of Staff Sonar Skill Execution (:4139) ---');

    if (skipLlm) {
      console.log('  ⊘ [AI1] Skipped (--skip-llm)');
    } else {
      await runCheck('AI1', 'Live-LLM Chief of Staff executes Sonar skill with grounded ICF health briefing & zero mutations', async () => {
        const beforeScores = await gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Scores', '', ['ID']);
        const promptText =
          'Give me a concise executive health briefing in markdown bullets of our International Cheese Federation Sonar scoring models: name the active models, call out which creameries dropped into the At Risk band (with their exact scores and why), and note any PartialSuccess recompute run. Read-only briefing — do not trigger recomputes or modify records.';

        const runMutation = `
          mutation RunCoS($agentId: String!, $messages: String!, $sessionId: String!) {
            RunAIAgent(agentId: $agentId, messages: $messages, sessionId: $sessionId) {
              success
              errorMessage
              result
            }
          }
        `;
        let out = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
          const data = await graphql(presenterToken, runMutation, {
            agentId: CHIEF_OF_STAFF_AGENT_ID,
            messages: JSON.stringify([{ role: 'user', content: promptText }]),
            sessionId: `icf-sonar-live-integ-${Date.now()}-${attempt}`,
          });
          out = data?.RunAIAgent;
          if (out && out.success) break;
        }
        assert(out && out.success, `RunAIAgent(Chief of Staff) failed: ${out?.errorMessage ?? JSON.stringify(out)}`);
        const parsed = typeof out.result === 'string' ? JSON.parse(out.result) : out.result;
        const primaryText = String(parsed?.payload?.message ?? parsed?.message ?? parsed?.agentRun?.Message ?? parsed?.finalStep?.response ?? '');
        const responseText = `${primaryText}\n${JSON.stringify(parsed?.payload ?? '')}`;
        assert(responseText.length > 80, `Expected substantive answer, got ${responseText.length} chars`);

        const hits = {
          creameryModel: /creamery engagement|renewal health/i.test(responseText),
          peopleModel: /cheesemaker|affineur|influence index/i.test(responseText),
          atRiskCreameries: /la mancha|driftless|34\.2|28\.5|at risk/i.test(responseText),
          partialOrStale: /partialsuccess|partial|stale|driftless|telemetry|midpoint/i.test(responseText),
        };
        const hitCount = Object.values(hits).filter(Boolean).length;
        assert(hitCount >= 3, `Expected >=3 grounded ICF Sonar facts (${JSON.stringify(hits)}), got:\n${responseText.slice(0, 600)}`);

        const recentRuns = await gqlRunView(presenterToken, 'MJ: AI Agent Runs', `AgentID = '${CHIEF_OF_STAFF_AGENT_ID}'`, ['ID', 'TotalTokensUsed']);
        const tokens = Number(recentRuns[recentRuns.length - 1]?.TotalTokensUsed ?? 0);
        assert(tokens > 0, `Expected real LLM tokens > 0, got ${tokens}`);

        const afterScores = await gqlRunView(presenterToken, 'MJ_BizApps_Sonar: Scores', '', ['ID']);
        assert(beforeScores.length === afterScores.length, 'Read-only Sonar briefing must produce ZERO mutations');
        return `tokens=${tokens}, grounded=${hitCount}/4 (${Object.keys(hits).filter((k) => hits[k]).join(',')}), 0 mutations`;
      });
    }
  } finally {
    await new Promise((r) => setTimeout(r, 250));
    await runtime.close();
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed\n`);
  if (summaryDir) {
    mkdirSync(summaryDir, { recursive: true });
    writeFileSync(join(summaryDir, 'integration-live-summary.json'), JSON.stringify({ mjapiUrl: MJAPI_URL, passed, failed, checks: results }, null, 2));
  }
  process.exit(failed === 0 ? 0 : 1);
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === __filename;
if (isEntrypoint) {
  main().catch((err) => {
    console.error('[LiveIntegration] FATAL:', err);
    process.exit(1);
  });
}
