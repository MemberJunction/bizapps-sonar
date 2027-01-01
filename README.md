# MemberJunction BizApps Sonar

> **Configurable, explainable engagement & health scoring — built as a MemberJunction Open App.**
> Point Sonar at any MemberJunction entity, compose multi-factor Boost/Decay/Penalty rubrics as data, commission AI-authored custom signals behind an approval gate, and surface worst-first triage lists before high-value members or accounts quietly drift away.

![BizApps Sonar Portfolio Overview — International Cheese Federation Showcase](docs/images/readme/01-sonar-overview.png)

> **Looking for the full functional & architectural walkthrough?** Read the public **[International Cheese Federation (More Cheese) Showcase Guide (`docs/SHOWCASE_GUIDE.md`)](docs/SHOWCASE_GUIDE.md)** — covering end-to-end user journeys, Signal Studio authoring, Chief of Staff AI prompts, GraphQL wire permissions, and the live integration test matrix.

---

## Why Sonar?

Most engagement scores fail for the same two reasons: either they live in an opaque spreadsheet that goes stale every quarter, or they sit inside a black-box vendor model that cannot explain *why* a member's health dropped from `78` to `29`.

**BizApps Sonar** solves both natively on [MemberJunction](https://github.com/MemberJunction/MJ):

- **Models as data, versions as immutable snapshots.** Define any number of concurrent scoring models (`ScoreModel`) anchored to any MJ entity (`Organizations`, `People`, `Members`, `Donors`, `Chapters`), with weighted rubrics, rolling time windows, score band sets, and reproducible published `ScoreModelVersion` snapshots.
- **One contract for SQL and code-backed signals.** Mix fast set-based declarative SQL factors (`Count`, `Sum`, `Avg`, `Min`, `Max`, `DistinctCount`, `Exists`, `Recency` with half-life decay) alongside custom Action-backed signals (`FactorType = 'ActionBacked'`) behind a formal **Signal Studio** review & approval gate.
- **Explainable by construction.** Every persisted `Score` stores per-factor `ScoreFactorContribution` records, historical `ScoreHistory` trajectories, and `ScoreBandTransition` worsening/improving alerts so operators immediately see *what moved and why*.
- **AI Chief of Staff native.** Ships an active `Sonar` skill for MemberJunction's Chief of Staff agent — answering executive churn questions, surfacing unhandled band drops, and flagging `PartialSuccess` recompute runs with inline record citations and zero mutations.

---

## Visual Feature Tour (International Cheese Federation Showcase)

All screenshots below are rendered directly from the live MemberJunction host using our self-contained **International Cheese Federation (ICF)** showcase seed (`pnpm run seed:showcase`).

### 1. Model Builder & Multi-Factor Rubrics
Compose concurrent scoring models for member creameries, individual cheesemakers, and draft export-readiness initiatives. Each model pairs normalized factors (`MinMax`, `Percentile`, `Banded`, `Logistic`) with `Additive`, `Boost`, and `Penalty` weights under `WeightedSum` scoring.

![BizApps Sonar Model Builder Catalog](docs/images/readme/02-sonar-models-builder.png)

![BizApps Sonar Model Detail — 5-Factor Creamery Engagement Rubric](docs/images/readme/03-sonar-model-detail.png)

### 2. Signal Studio — AI-Authored Custom Signals with Approval Gate
When a signal requires logic beyond declarative SQL (such as cave microclimate humidity band compliance or cold-chain freight punctuality), commission a Runtime factor action in **Signal Studio**. Signals enter **For Review** (`Pending`), are tested against live anchor records, and only enter the **Library** (`Approved`) once verified.

![BizApps Sonar Signal Studio — Review Queue and Approved Signal Library](docs/images/readme/04-sonar-signal-studio.png)

### 3. Engagement Manager — Worst-First Triage & Per-Factor Explainability
Rank every scored organization or person worst-first, filter by band (`At Risk`, `Watch`, `Healthy`), and inspect the exact factor-by-factor breakdown behind every score — such as **Driftless Valley Creameries (`29/100`, `At Risk`, `Δ -18`)** vs. **Val d'Isère Alpine Creamery (`92/100`, `Healthy`, `Δ +24`)**.

![BizApps Sonar Engagement Manager — Creamery Cohorts and Factor Explainability](docs/images/readme/05-sonar-engagement-cohorts.png)

### 4. Engine Operations — Recompute Telemetry & Config Governance
Monitor scheduled full-population and event-driven incremental recompute runs, track Action-backed cost units (`IsExpensive`), isolate `PartialSuccess` telemetry gaps, and inspect published version diffs in the immutable config audit trail.

![BizApps Sonar Engine Operations — Recompute Telemetry and PartialSuccess Diagnostics](docs/images/readme/06-sonar-admin-ops.png)

### 5. Chief of Staff AI — Grounded Executive Churn Briefings
Ask MemberJunction's Chief of Staff agent (`@Chief of Staff`) for an executive health summary. Using the `Sonar` skill with RLS-safe `Get Records` / `Sonar: Find Models` actions, Sage synthesizes active models, At Risk creameries, factor drivers, and `PartialSuccess` runs with clickable record citations.

![BizApps Sonar Chief of Staff AI Executive Health Briefing](docs/images/readme/07-chief-of-staff-ai-sonar.png)

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["MJExplorer Angular (@mj-biz-apps/sonar-ng)"]
        OV["Portfolio Overview"]
        MB["Model Builder"]
        SS["Signal Studio"]
        EM["Engagement Triage"]
        AO["Engine Operations"]
    end

    subgraph Server["MJAPI GraphQL + Actions"]
        GQL["Sonar Resolvers (@mj-biz-apps/sonar-server)"]
        ACT["Sonar Actions & Authoring (@mj-biz-apps/sonar-actions)"]
        COS["Chief of Staff Sonar Skill"]
    end

    subgraph Engine["Scoring Runtime (@mj-biz-apps/sonar-engine)"]
        FC["FactorCompiler (Set-Based SQL)"]
        NE["NormalizationEngine (MinMax / Percentile / Logistic)"]
        RO["RecomputeOrchestrator (Full & Incremental)"]
    end

    subgraph DB["__mj_BizAppsSonar Schema (SQL Server & PostgreSQL)"]
        CFG["ScoreModel / Version / Factor / ModelFactor / BandSet"]
        RUN["Score / FactorContribution / History / BandTransition"]
        OPS["RecomputeRun / AuditEvent"]
    end

    Client --> GQL
    Client --> ACT
    COS --> ACT
    GQL --> Engine
    ACT --> Engine
    FC --> DB
    NE --> RO
    RO --> DB
```

---

## Quick Start & Installation

### Requirements
- MemberJunction host `>=6.1.0-edge.4 <7.0.0`
- SQL Server or PostgreSQL 16+ (owns schema `__mj_BizAppsSonar`)
- AI provider configured in MJ host for the authoring agent, Signal Studio commissioning, and Chief of Staff skill

### Install as a MemberJunction Open App

```bash
mj app install https://github.com/MemberJunction/bizapps-sonar \
  --version v0.3.0 \
  --dangerously-ignore-dbl-underscore-schema-rule
```

### Seed the More Cheese Showcase, Run Live Tests & Refresh Screenshots

```bash
# 1. Seed the idempotent International Cheese Federation (ICF) dataset
pnpm run seed:showcase

# 2. Run live CRUD + multi-persona GraphQL wire permissions + Chief of Staff LLM tests
pnpm run test:integration:live

# 3. Refresh all 7 HiDPI marketing screenshots against a running MJExplorer host
MJ_EXPLORER_URL=http://localhost:4207 pnpm run screenshots:refresh
```

---

## Development & Testing

```bash
pnpm install                                  # Install workspace dependencies at repo root
pnpm run build                                # Build all @mj-biz-apps/sonar-* packages (Turborepo)
pnpm --filter "@mj-biz-apps/sonar-*" run test # Run package unit tests
pnpm run lint:distribution                    # Validate SQL Server + PostgreSQL migration portability
pnpm run check:pg-parity                      # Verify MSSQL <-> PostgreSQL migration parity
```

### Repository Layout

| Path | Package / Purpose |
|---|---|
| `packages/Entities/` | `@mj-biz-apps/sonar-entities` — CodeGen entity subclasses, Zod schemas, shared `SonarEngineBase` |
| `packages/Engine/` | `@mj-biz-apps/sonar-engine` — `FactorCompiler`, `NormalizationEngine`, `ScoringEngine`, `RecomputeOrchestrator` |
| `packages/CoreEntitiesServer/` | `@mj-biz-apps/sonar-core-entities-server` — Server-side entity hooks |
| `packages/Actions/` | `@mj-biz-apps/sonar-actions` — Sonar actions, `SonarListFactorActions`, authoring & Chief of Staff tools |
| `packages/Server/` | `@mj-biz-apps/sonar-server` — Server bootstrap & GraphQL resolvers |
| `packages/Angular/` | `@mj-biz-apps/sonar-ng` — Portfolio, Model Builder, Signal Studio, Engagement Manager, Engine Operations |
| `migrations/` & `migrations-pg/` | Skyway SQL Server & PostgreSQL migrations for `__mj_BizAppsSonar` |
| `metadata/` | Declarative `mj-sync` metadata (bands, time windows, actions, queries, Chief of Staff `Sonar` skill) |
| `scripts/seed-more-cheese-sonar.mjs` | Self-contained, idempotent ICF showcase seeder (`pnpm run seed:showcase`) |
| `scripts/capture-readme-screenshots.mjs` | Automated Playwright HiDPI screenshot pipeline (`pnpm run screenshots:refresh`) |
| `test-harnesses/integration-live.mjs` | Live CRUD + GraphQL wire permissions + Chief of Staff LLM suite (`pnpm run test:integration:live`) |
| `docs/SHOWCASE_GUIDE.md` | Complete ICF functional, AI, security, and architectural showcase walkthrough |
| `docs/README_SCREENSHOTS_PLAYBOOK.md` | Reproducible playbook for refreshing screenshots |

## Further Reading

- **[Notifications & Unified Inbox (`docs/NOTIFICATIONS.md`)](docs/NOTIFICATIONS.md)** — Notification types, risk-band priority escalation, `ActionCompletedAt` recovery hooks, and client toast boundary
- **[Built-In Data Explorer Views (`docs/BUILT_IN_VIEWS.md`)](docs/BUILT_IN_VIEWS.md)** — Out-of-the-box views catalog, workflows, stable deep links, and admin governance
- **[Showcase Guide (`docs/SHOWCASE_GUIDE.md`)](docs/SHOWCASE_GUIDE.md)** — Detailed International Cheese Federation walkthrough
- **[README Screenshots Playbook (`docs/README_SCREENSHOTS_PLAYBOOK.md`)](docs/README_SCREENSHOTS_PLAYBOOK.md)** — How to re-seed and refresh screenshots
- **[Product Plan & Architecture (`plans/plan.md`)](plans/plan.md)** — Data model, scoring pipeline, and roadmap
- **[MemberJunction Platform](https://github.com/MemberJunction/MJ)** — Open App specification and CLI
