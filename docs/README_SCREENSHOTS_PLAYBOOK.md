# README Screenshots Playbook — BizApps Sonar

This playbook documents how to reproducibly seed the public-safe **International Cheese Federation (ICF)** More Cheese showcase dataset, verify live CRUD / GraphQL wire permissions / Chief of Staff AI execution, and refresh the HiDPI marketing screenshots used in [`README.md`](../README.md) and [`docs/SHOWCASE_GUIDE.md`](./SHOWCASE_GUIDE.md).

## Public-Cleanliness Rules (Mandatory)

- Every screenshot **must** be captured as **Claire Dubois** (`claire.dubois@morecheese.org`, avatar `CD`, Managing Director of the International Cheese Federation).
- **Zero proprietary or personal data** may appear in any seed record, screenshot, prompt, or document.
- Every PNG **must** be visually inspected with an image viewer / `read_file`, have **0 browser console errors**, and be under **500 KB** (`1440×900` logical viewport at `2×` HiDPI).

## Prerequisites

1. A running MemberJunction host with `@mj-biz-apps/sonar-*` and `@mj-biz-apps/common-*` installed and migrated (`__mj_BizAppsSonar` + `__mj_BizAppsCommon`).
2. `MJAPI` running (e.g. `http://localhost:4139` or `http://localhost:4000`) with local dev auth configured for `claire.dubois@morecheese.org` (`MJ_DEV_AUTH_ENABLED=true`, `MJ_DEV_AUTH_DEFAULT_EMAIL=claire.dubois@morecheese.org`).
3. `MJExplorer` running (e.g. `http://localhost:4207` or `http://localhost:4200`) pointing at that `MJAPI`.
4. `playwright-cli` installed on `PATH` (or via `PLAYWRIGHT_CLI_BIN`).

## Step 1 — Seed the Idempotent ICF Showcase Dataset

```bash
pnpm run seed:showcase
```

This runs [`scripts/seed-more-cheese-sonar.mjs`](../scripts/seed-more-cheese-sonar.mjs) with deterministic UUIDs so repeated executions are 100% idempotent. It seeds:

- **8 ICF Member Creameries** (`Val d'Isère Alpine Creamery`, `Hokkaido Alpine Dairy`, `Parmigiano Heritage Collective`, `Somerset Cheddar Guild`, `Nordic Cloudberry Creamery`, `Appenzell Cellar Works`, `La Mancha Sheep Collective`, `Driftless Valley Creameries`) and **10 ICF Cheesemakers & Affineurs**.
- **3 Concurrent Score Models**:
  1. **ICF Creamery Engagement & Renewal Health** (`Active`, `WeightedSum`, 5 declarative factors including `Boost` and `Penalty`, calibrated `v1.0`).
  2. **ICF Cheesemaker & Affineur Influence Index** (`Active`, `WeightedSum`, 4 declarative factors, calibrated `v1.0`).
  3. **ICF Raw-Milk Export Readiness Index** (`Draft`, ready for live rubric tuning).
- **3 Signal Studio Runtime Actions** (`2 Approved` in the Library + `1 Pending` in the For Review queue, with inspectable scoring JavaScript).
- **18 Persisted Scores**, **80 Factor Contributions**, **70 Score History Points**, **5 Band Transitions** (4 unhandled `Worsening` alerts), **4 Recompute Runs** (including 1 `PartialSuccess` diagnostic run), and **2 Config Audit Events**.

## Step 2 — Run Live Integration Verification

```bash
pnpm run test:integration:live
```

This runs [`test-harnesses/integration-live.mjs`](../test-harnesses/integration-live.mjs) against live `MJAPI` and SQL Server:

- **Pillar 1 (`L1`–`L3`)**: Creates a temporary ICF `ScoreModel`, `Factor`, `ModelFactor`, `ScoreModelVersion`, `Score`, and `ScoreFactorContribution`, verifies GraphQL readback, and tears everything down cleanly.
- **Pillar 2 (`R1`–`R3`)**: Exercises multi-persona GraphQL wire permissions across **Claire Dubois** (`Owner`), **Bianca Fonseca** (`UI` Analyst), and **Catarina Silva** (`Form Respondent` / `Space Participant` — verifying **0 leaked models, scores, or runs**).
- **Pillar 3 (`AI1`)**: Invokes live-LLM **Chief of Staff** (`Sonar` skill) and asserts grounded ICF facts (active models, At Risk creameries, `PartialSuccess` run) with **0 database mutations**.

## Step 3 — Refresh HiDPI Screenshots

```bash
# Refresh all 7 screenshots
MJ_EXPLORER_URL=http://localhost:4207 pnpm run screenshots:refresh

# Refresh specific shots only (e.g., Signal Studio and Admin Ops)
MJ_EXPLORER_URL=http://localhost:4207 pnpm run screenshots:refresh -- --only 4,6

# Skip the live-LLM chat shot (1-6 only)
MJ_EXPLORER_URL=http://localhost:4207 pnpm run screenshots:refresh -- --skip-chat
```

## Shot Manifest

| # | Output File | Surface | What Must Be Visible |
|---|---|---|---|
| 1 | `docs/images/readme/01-sonar-overview.png` | **Portfolio Overview** | 2 Active + 1 Draft ICF models, band health gauges, unhandled worsening alerts |
| 2 | `docs/images/readme/02-sonar-models-builder.png` | **Model Builder Catalog** | All 3 ICF models with factor counts, combine strategy, and status pills |
| 3 | `docs/images/readme/03-sonar-model-detail.png` | **Model Detail & Weights** | 5-factor rubric for *ICF Creamery Engagement & Renewal Health* (`WeightedSum`, Boost/Decay/Penalty, live preview) |
| 4 | `docs/images/readme/04-sonar-signal-studio.png` | **Signal Studio** | `FOR REVIEW (1)` + `LIBRARY (2)` runtime signals with live JavaScript workbench open |
| 5 | `docs/images/readme/05-sonar-engagement-cohorts.png` | **Engagement Triage Workspace** | Ranked creameries worst-first (`Driftless Valley 29/100 At Risk`) + per-factor explainability drill-down |
| 6 | `docs/images/readme/06-sonar-admin-ops.png` | **Engine Operations** | Recompute run table with 75% success rate, `PartialSuccess` diagnostic badge, crisp non-wrapping cost/status columns |
| 7 | `docs/images/readme/07-chief-of-staff-ai-sonar.png` | **Chief of Staff AI (`/app/chat`)** | Completed live-LLM markdown health briefing naming active models, At Risk creameries, and `PartialSuccess` run |

## Step 4 — Visual QA & Cleanliness Checklist

- Inspect every PNG visually for clipping, `"undefined"`, raw UUIDs, console errors, or loading spinners.
- Verify every PNG is `< 500 KB`.
- Confirm zero proprietary strings appear in any doc, script, or screenshot.
