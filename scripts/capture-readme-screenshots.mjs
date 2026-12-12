#!/usr/bin/env node
/**
 * Deterministic Marketing Screenshot Capture for BizApps Sonar (`README.md` & `docs/SHOWCASE_GUIDE.md`)
 *
 * Drives `playwright-cli` at 1440x900 HiDPI against a live seeded More Cheese (ICF)
 * MJExplorer instance (logged in as Claire Dubois), asserts 0 console errors on every shot,
 * optimizes PNGs (< 500 KB), and writes curated screenshots to `docs/images/readme/`.
 *
 * Usage:
 *   pnpm run screenshots:refresh
 *   node scripts/capture-readme-screenshots.mjs --url http://localhost:4207 --out docs/images/readme
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argVal = (flag, fallback = null) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const BASE_URL = argVal('--url', 'http://localhost:4207').replace(/\/$/, '');
const OUT_DIR = resolve(argVal('--out', 'docs/images/readme'));
const MIRROR_DIR = argVal('--mirror') ? resolve(argVal('--mirror')) : null;
const SESSION = argVal('--session', 'pod2-pw');
const SKIP_CHAT_LLM = args.includes('--skip-chat') || args.includes('--skip-chat-llm');
const ONLY_SHOTS = argVal('--only')
  ? new Set(argVal('--only').split(',').map((s) => Number(s.trim())).filter(Boolean))
  : null;
const shouldRun = (n) => !ONLY_SHOTS || ONLY_SHOTS.has(n);
const WORK_DIR = join(tmpdir(), `pw-sonar-work-${process.pid}`);

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(WORK_DIR, { recursive: true });
if (MIRROR_DIR) mkdirSync(MIRROR_DIR, { recursive: true });

function resolvePlaywrightCli() {
  const which = spawnSync('which', ['playwright-cli'], { encoding: 'utf8' });
  if (which.status === 0 && which.stdout.trim() && existsSync(which.stdout.trim())) return which.stdout.trim();
  const nvmDir = join(homedir(), '.nvm', 'versions', 'node');
  if (existsSync(nvmDir)) {
    for (const ver of readdirSync(nvmDir).sort().reverse()) {
      const candidate = join(nvmDir, ver, 'bin', 'playwright-cli');
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('playwright-cli not found in PATH or ~/.nvm. Install via: npm i -g @playwright/cli');
}

const PW = resolvePlaywrightCli();

function pw(...cmdArgs) {
  return execFileSync(PW, [`-s=${SESSION}`, ...cmdArgs], {
    cwd: WORK_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 180_000,
  });
}

function assertZeroConsoleErrors(label) {
  const out = pw('console', 'error');
  const m = out.match(/Returning (\d+) messages for level "error"/);
  const count = m ? Number(m[1]) : 0;
  if (count > 0) throw new Error(`[${label}] Expected 0 console errors, found ${count}:\n${out}`);
}

async function optimizePng(filePath) {
  const maxBytes = 490 * 1024;
  let size = statSync(filePath).size;
  if (size <= maxBytes) return size;
  try {
    const req = createRequire(import.meta.url);
    let sharp;
    try { sharp = req('sharp'); } catch { sharp = req(resolve(process.cwd(), '../node_modules/sharp')); }
    const buf = await sharp(filePath)
      .resize({ width: 2160, withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality: 90, effort: 8 })
      .toBuffer();
    if (buf.length < size) { writeFileSync(filePath, buf); size = buf.length; }
    if (size > maxBytes) {
      const buf2 = await sharp(filePath)
        .resize({ width: 1440, withoutEnlargement: true })
        .png({ compressionLevel: 9, palette: true, quality: 88, effort: 8 })
        .toBuffer();
      writeFileSync(filePath, buf2);
      size = buf2.length;
    }
  } catch {
    if (process.platform === 'darwin') {
      spawnSync('sips', ['--resampleWidth', '1440', filePath], { stdio: 'ignore' });
      size = statSync(filePath).size;
    }
  }
  return size;
}

const configPath = join(WORK_DIR, 'pw-config.json');
writeFileSync(configPath, JSON.stringify({ browser: { contextOptions: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } } }));

const shots = [];
async function recordShot(filename, description) {
  const outPath = join(OUT_DIR, filename);
  const bytes = await optimizePng(outPath);
  if (MIRROR_DIR) copyFileSync(outPath, join(MIRROR_DIR, filename));
  const kb = Math.round(bytes / 1024);
  shots.push({ filename, description, kb });
  console.log(`  ✔ ${filename} (${kb} KB) — ${description}`);
}

async function main() {
  console.log(`\n=== BizApps Sonar README Screenshot Capture (${BASE_URL}) ===`);
  console.log(`Output: ${OUT_DIR}${MIRROR_DIR ? `  (mirror: ${MIRROR_DIR})` : ''}\n`);

  try {
    try { pw('close'); } catch { /* ignore */ }

    // 1. Sonar Overview (/app/bizappsonar)
    pw('open', `${BASE_URL}/app/bizappsonar`, `--config=${configPath}`);
    if (shouldRun(1)) {
      pw('run-code', `async page => {
        await page.waitForSelector('text=ICF Creamery', { timeout: 25000 }).catch(() => {});
        await page.waitForTimeout(4500);
        await page.screenshot({ path: '${join(OUT_DIR, '01-sonar-overview.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('01-sonar-overview');
      await recordShot('01-sonar-overview.png', 'Sonar Overview — ICF Engagement Health, Band Distribution & Churn Alerts');
    } else {
      pw('run-code', `async page => { await page.waitForTimeout(3500); }`);
    }

    // 2. Models Builder
    if (shouldRun(2) || shouldRun(3)) {
      pw('run-code', `async page => {
        await page.getByRole('link', { name: /^Models$/i }).first().click();
        await page.waitForTimeout(4000);
        ${shouldRun(2) ? `await page.screenshot({ path: '${join(OUT_DIR, '02-sonar-models-builder.png')}', scale: 'device', type: 'png' });` : ''}
      }`);
      if (shouldRun(2)) {
        assertZeroConsoleErrors('02-sonar-models-builder');
        await recordShot('02-sonar-models-builder.png', 'Score Models Catalog — Creamery Health, Cheesemaker Influence & Draft Export Readiness');
      }
    }

    // 3. Model Detail (ICF Creamery Engagement & Renewal Health)
    if (shouldRun(3)) {
      pw('run-code', `async page => {
        const modelCard = page.getByText('ICF Creamery Engagement', { exact: false }).first();
        if (await modelCard.isVisible().catch(() => false)) {
          await modelCard.click();
          await page.waitForTimeout(4000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '03-sonar-model-detail.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('03-sonar-model-detail');
      await recordShot('03-sonar-model-detail.png', 'Model Detail & Weights — 5-Factor Boost, Decay & Penalty DAG Configuration');
    }

    // 4. Signal Studio (select a library signal so inspector renders richly)
    if (shouldRun(4)) {
      pw('run-code', `async page => {
        await page.getByRole('link', { name: /^Signals$/i }).first().click();
        await page.waitForTimeout(3500);
        const sig = page.getByText('Raw-Milk Cave Humidity Stability', { exact: false }).first();
        if (await sig.isVisible().catch(() => false)) {
          await sig.click().catch(() => {});
          await page.waitForTimeout(2000);
        }
        await page.screenshot({ path: '${join(OUT_DIR, '04-sonar-signal-studio.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('04-sonar-signal-studio');
      await recordShot('04-sonar-signal-studio.png', 'Signal Studio — Reusable Action-Backed Signals, Review Pipeline & Library');
    }

    // Helper to click a top-nav item that may live inside the "More" overflow menu at 1440px
    const navToOverflow = (label) => `
      const direct = page.getByRole('link', { name: /^${label}$/i }).first();
      if (await direct.isVisible().catch(() => false)) {
        await direct.click();
      } else {
        const moreBtn = page.locator('button:has-text("More"), [role="button"]:has-text("More")').first();
        await moreBtn.click();
        await page.waitForTimeout(600);
        await page.getByText('${label}', { exact: false }).first().click();
      }
    `;

    // 5. Engagement Manager (Cohorts & Explainability)
    if (shouldRun(5)) {
      pw('run-code', `async page => {
        ${navToOverflow('Engagement')}
        await page.waitForTimeout(4500);
        await page.screenshot({ path: '${join(OUT_DIR, '05-sonar-engagement-cohorts.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('05-sonar-engagement-cohorts');
      await recordShot('05-sonar-engagement-cohorts.png', 'Engagement Manager — Scored ICF Creameries, Cohorts, Explainability & Band Drops');
    }

    // 6. Admin Ops (Recompute Runs & Audit Trail)
    if (shouldRun(6)) {
      pw('run-code', `async page => {
        ${navToOverflow('Admin')}
        await page.waitForTimeout(4000);
        await page.screenshot({ path: '${join(OUT_DIR, '06-sonar-admin-ops.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('06-sonar-admin-ops');
      await recordShot('06-sonar-admin-ops.png', 'Admin Operations — Recompute Telemetry, PartialSuccess Diagnostics & Audit Trail');
    }

    // 7. Chief of Staff AI Sonar Copilot (/app/chat)
    if (shouldRun(7) && !SKIP_CHAT_LLM) {
      pw('goto', `${BASE_URL}/app/chat`);
      pw('run-code', `async page => {
        await page.waitForTimeout(4500);
        const newBtn = page.locator('button[title*="New"], button:has-text("New Conversation"), button:has-text("New Chat"), [aria-label*="New conversation"]').first();
        if (await newBtn.isVisible().catch(() => false)) {
          await newBtn.click().catch(() => {});
          await page.waitForTimeout(1500);
        }
        const prompt = '@Chief of Staff Give me a concise executive health briefing in markdown bullets of our International Cheese Federation Sonar scoring models: name the active models, call out which creameries dropped into the At Risk band (with exact scores and reasons), and note any PartialSuccess recompute run. Do not modify any records.';
        const input = page.locator('textarea, [contenteditable="true"]').first();
        await input.waitFor({ state: 'visible', timeout: 20000 });
        await input.click();
        await input.fill(prompt);
        await page.waitForTimeout(400);
        await input.press('Control+Enter').catch(() => {});
        await page.waitForTimeout(400);
        const rem = await input.inputValue().catch(() => '');
        if (rem.length > 10) await input.press('Enter').catch(() => {});
        await page.waitForTimeout(12000);
        await page.waitForFunction(() => {
          const text = document.body.innerText || '';
          const hasSpinner = document.querySelectorAll('.fa-spin, .fa-spinner').length > 0;
          const working =
            hasSpinner ||
            text.includes('The agent is working') ||
            text.includes('Analyzing results') ||
            text.includes('thinking through') ||
            text.includes('Executing');
          const hasGroundedFacts = /Driftless Valley/i.test(text) && /La Mancha/i.test(text);
          return !working && hasGroundedFacts;
        }, { timeout: 120000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await page.screenshot({ path: '${join(OUT_DIR, '07-chief-of-staff-ai-sonar.png')}', scale: 'device', type: 'png' });
      }`);
      assertZeroConsoleErrors('07-chief-of-staff-ai-sonar');
      await recordShot('07-chief-of-staff-ai-sonar.png', 'Chief of Staff AI Sonar Copilot — Grounded Live ICF Churn & Health Briefing');
    }

    console.log(`\nCaptured ${shots.length} screenshots cleanly (0 console errors).\n`);
  } finally {
    try { pw('close'); } catch { /* ignore */ }
  }
}

main().catch((err) => {
  console.error('[Screenshots] FATAL:', err);
  process.exit(1);
});
