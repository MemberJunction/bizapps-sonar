import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..');

test('bizapps-sonar integration-live.mjs declares L1-L3, R1-R3 with strict permission-denied matching and R3 positive control', () => {
  const src = readFileSync(join(HERE, 'integration-live.mjs'), 'utf8');
  for (const id of ['L1', 'L2', 'L3', 'R1', 'R2', 'R3']) {
    assert.match(src, new RegExp(`runCheck\\('${id}'`), `Missing check '${id}' in integration-live.mjs`);
  }
  assert.match(src, /--skip-llm/);
  assert.match(src, /PERMISSION_DENIED_RE/);
  assert.match(src, /CurrentUser\s*\{\s*ID\s+Email\s*\}/);
});

test('bizapps-sonar seed-more-cheese-sonar.mjs provisions RLS personas and fails loud on missing roles or Save() failure', () => {
  const src = readFileSync(join(REPO_ROOT, 'scripts', 'seed-more-cheese-sonar.mjs'), 'utf8');
  assert.match(src, /Required role '\$\{rn\}' not found in MJ: Roles/);
  assert.match(src, /const saved = await rec\.Save\(\);\s*if \(!saved\)/);
  assert.match(src, /catarina\.silva@morecheese\.org/);
});

test('bizapps-sonar e2e/sonar-smoke.spec.ts exists with fail-closed pageerror guard', () => {
  const specPath = join(REPO_ROOT, 'e2e', 'sonar-smoke.spec.ts');
  assert.ok(existsSync(specPath), 'Expected e2e/sonar-smoke.spec.ts');
  const src = readFileSync(specPath, 'utf8');
  assert.match(src, /page\.on\('pageerror'/);
  assert.match(src, /expect\(pageErrors/);
});

test('bizapps-sonar integration.yml preserves DAG order, common pre-clone, post-reconcile bypass, dynamicPackages, and exact-ID non-vacuity', () => {
  const yml = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'integration.yml'), 'utf8');
  const sqlSplit = yml.split('\n  integration-sqlserver:\n');
  assert.equal(sqlSplit.length, 2);
  const pgSplit = sqlSplit[1].split('\n  integration-postgres:\n');
  assert.equal(pgSplit.length, 2);
  const [sqlBlock, pgBlock] = pgSplit;

  assert.doesNotMatch(sqlBlock, /uses:\s*actions\/checkout[\s\S]*?path:\s*\.\.\//);
  const cloneIdx = sqlBlock.indexOf('Shallow-clone bizapps-common into parent workspace before ci-install');
  const installIdx = sqlBlock.indexOf('uses: ./.github/actions/ci-install');
  const mjIdx = sqlBlock.indexOf('Apply MJ Core migrations');
  const commonIdx = sqlBlock.indexOf('Apply BizApps Common migrations');
  const sonarIdx = sqlBlock.indexOf('Apply BizApps Sonar migrations');
  const bypassIdx = sqlBlock.indexOf("DATABASE_PRINCIPAL_ID(N'mj_rls_bypass') IS NULL", sonarIdx);
  const seedIdx = sqlBlock.indexOf('node scripts/seed-more-cheese-sonar.mjs');
  const regIdx = sqlBlock.indexOf("PackageName: '@mj-biz-apps/sonar-server'");
  const runIdx = sqlBlock.indexOf('node test-harnesses/integration-live.mjs --skip-llm');
  const vacIdx = sqlBlock.indexOf("const required = ['L1', 'L2', 'L3', 'R1', 'R2', 'R3'];");
  assert.ok(
    cloneIdx > 0 && installIdx > cloneIdx && mjIdx > installIdx && commonIdx > mjIdx &&
    sonarIdx > commonIdx && bypassIdx > sonarIdx && seedIdx > bypassIdx &&
    regIdx > seedIdx && runIdx > regIdx && vacIdx > runIdx,
  );
  assert.ok(sqlBlock.includes('MJ_DEV_AUTH_ENABLED=true'));

  const pgCloneIdx = pgBlock.indexOf('Shallow-clone bizapps-common into parent workspace before ci-install');
  const pgInstallIdx = pgBlock.indexOf('uses: ./.github/actions/ci-install');
  const pgMjIdx = pgBlock.indexOf('Apply MJ Core PG migrations');
  const pgCommonIdx = pgBlock.indexOf('Apply BizApps Common PG migrations');
  const pgSonarIdx = pgBlock.indexOf('Apply BizApps Sonar PG migrations');
  const pgVerifyIdx = pgBlock.indexOf('Verify PostgreSQL __mj_bizappssonar schema objects');
  assert.ok(
    pgCloneIdx > 0 && pgInstallIdx > pgCloneIdx && pgMjIdx > pgInstallIdx &&
    pgCommonIdx > pgMjIdx && pgSonarIdx > pgCommonIdx && pgVerifyIdx > pgSonarIdx,
  );
});
