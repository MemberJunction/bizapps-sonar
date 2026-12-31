---
name: refresh-readme-screenshots
description: Re-seed the public-safe International Cheese Federation (ICF) More Cheese showcase dataset for BizApps Sonar, run live integration verification, and recapture HiDPI marketing screenshots for README.md and docs/SHOWCASE_GUIDE.md.
---

# Refresh README Screenshots — BizApps Sonar

Use this skill whenever Sonar's UI, scoring models, Signal Studio, Admin Ops, or Chief of Staff skill changes and the marketing screenshots in `docs/images/readme/` need to be refreshed.

## Mandatory Guardrails

1. **Public-Safe ICF Persona Only**: Authenticate `MJExplorer` as **Claire Dubois** (`claire.dubois@morecheese.org`, Managing Director, International Cheese Federation, avatar `CD`). Never capture screenshots with personal or proprietary accounts, emails, or data.
2. **Idempotent Seeding First**: Always run `pnpm run seed:showcase` before capturing so deterministic ICF creameries, models, factors, runtime Signal Studio actions, scores, band transitions, and recompute runs are present.
3. **Zero Console Errors & Visual Verification**: Every shot must complete with 0 browser console errors, stay under `500 KB` at `1440×900 @2x`, and be visually inspected via an image reader before committing.

## Workflow

### 1. Ensure Live Stack Is Running
- Verify `MJAPI` (default `http://localhost:4139` or `$MJAPI_URL`) and `MJExplorer` (default `http://localhost:4207` or `$MJ_EXPLORER_URL`) are up and healthy.
- Confirm `MJ_DEV_AUTH_DEFAULT_EMAIL=claire.dubois@morecheese.org` in your host `.env`.

### 2. Re-Seed ICF Showcase Data
```bash
pnpm run seed:showcase
```
Runs `scripts/seed-more-cheese-sonar.mjs`. Verify idempotency if you changed the seeder by running it twice.

### 3. Run Live Integration Tests
```bash
pnpm run test:integration:live
```
Confirms live CRUD (`L1`–`L3`), multi-persona GraphQL wire permissions (`R1`–`R3`), and live-LLM Chief of Staff `Sonar` skill grounding (`AI1`) with zero mutations.

### 4. Capture HiDPI Screenshots
```bash
# Capture all 7 shots
pnpm run screenshots:refresh

# Capture specific shots only (1=Overview, 2=Models, 3=Model Detail, 4=Signal Studio, 5=Engagement, 6=Admin Ops, 7=Chief of Staff)
pnpm run screenshots:refresh -- --only 4,6,7
```
Override endpoints if needed with `MJ_EXPLORER_URL`, `MJAPI_URL`, and `PW_SESSION`.

### 5. Visually Inspect Every PNG
Inspect every generated file in `docs/images/readme/01-*.png` through `07-*.png`:
- Verify **Claire Dubois (`CD`)** in the top-right avatar.
- Verify **no loading spinners**, **no red validation banners** on healthy seeded models, **no clipped pills** (`PartialSuccess`), and **no mid-stream AI responses** on Shot 7.
- Verify every PNG is `< 500 KB`.

### 6. Reference Playbook
See [`docs/README_SCREENSHOTS_PLAYBOOK.md`](../../../docs/README_SCREENSHOTS_PLAYBOOK.md) for the complete shot manifest and troubleshooting steps.
