# BizApps Sonar — International Cheese Federation (ICF) Showcase Guide

This public walkthrough demonstrates **MemberJunction BizApps Sonar** end-to-end using the **International Cheese Federation (ICF)** — a global guild of artisan creameries, master cheesemakers, cave affineurs, and international sensory judges.

Everything in this guide is 100% reproducible against any local MemberJunction host running BizApps Sonar + BizApps Common by running:

```bash
pnpm run seed:showcase
pnpm run test:integration:live
```

---

## 1. Executive Story & Showcase Personas

The ICF leadership team monitors member creamery renewal risk and individual cheesemaker guild influence across continents. Instead of discovering attrition after an annual membership lapses, Managing Director **Claire Dubois** uses Sonar to track multi-factor behavioral signals continuously.

| Persona | Email | Roles | Sonar Access |
|---|---|---|---|
| **Claire Dubois** | `claire.dubois@morecheese.org` | `Owner` (`Developer`, `UI`, `Integration`) | Full portfolio governance, model publishing, Signal Studio approval, Chief of Staff briefings |
| **Bianca Fonseca** | `bianca.fonseca@morecheese.org` | `UI` | Read-only analyst access to active ICF scoring models, cohorts, and factor explainability |
| **Catarina Silva** | `catarina.silva@morecheese.org` | `Form Respondent`, `Space Participant` | External persona — denied all Sonar models, scores, and recompute runs over the GraphQL wire (`0` leaked rows) |

---

## 2. Portfolio Command Center

Opening **Sonar → Overview** presents a single executive command center showing active vs. draft scoring models, band distributions (`Healthy`, `Watch`, `At Risk`), and unhandled worsening transitions requiring immediate outreach.

![Portfolio Overview](./images/readme/01-sonar-overview.png)

### Seeded ICF Scoring Models

| Model | Anchor Entity | Status | Strategy | Factors |
|---|---|---|---|---|
| **ICF Creamery Engagement & Renewal Health** | `MJ_BizApps_Common: Organizations` | `Active` (`v1.0`) | `WeightedSum` | 5 factors (3 Additive, 1 Boost, 1 Penalty) |
| **ICF Cheesemaker & Affineur Influence Index** | `MJ_BizApps_Common: People` | `Active` (`v1.0`) | `WeightedSum` | 4 factors (2 Additive, 1 Boost, 1 Penalty) |
| **ICF Raw-Milk Export Readiness Index** | `MJ_BizApps_Common: Organizations` | `Draft` | `WeightedSum` | Open sandbox for rubric experimentation |

---

## 3. Model Builder & Multi-Factor Rubric Architecture

Navigating to **Sonar → Models** lets operators inspect published rubrics or author new models as pure configuration data.

![Model Builder Catalog](./images/readme/02-sonar-models-builder.png)

Selecting **ICF Creamery Engagement & Renewal Health** opens the 5-factor rubric DAG:

1. **Competition Entry Momentum** (`Count` · `MinMax` · `30%` Additive · 180-day half-life)
2. **Sensory Judging Participation** (`Count` · `Percentile` · `25%` Additive · 120-day half-life)
3. **Cave Compliance Telemetry Score** (`Avg` · `Banded` · `25%` Additive · 90-day half-life)
4. **World Cheese Congress Boost** (`Exists` · `None` · `15%` Boost)
5. **Cold-Chain Incident Penalty** (`Count` · `Logistic` · `20%` Penalty · inverted higher-is-worse)

![Model Detail — 5-Factor Creamery Rubric](./images/readme/03-sonar-model-detail.png)

Published versions (`v1.0 — FY2026 Calibrated`) are locked against silent edits; operators click **Unpublish to edit** or publish a new version snapshot so every historical score remains auditable.

---

## 4. Signal Studio — Governed Custom Signals

Not every meaningful business signal fits cleanly into a single SQL aggregate. **Signal Studio** gives domain teams a governed pipeline (**In Flight → For Review → Library**) for Action-backed JavaScript/TypeScript signals that conform to Sonar's `AnchorRecordID` → `Value` contract:

- **For Review (`Pending`)**: `ICF Signal: Starter-Culture Peer Mentorship Index` — AI-authored signal awaiting review and live sample testing before approval.
- **Library (`Approved`, `CodeLocked`)**:
  - `ICF Signal: Raw-Milk Cave Humidity Stability` (verifies sandstone aging cave telemetry within `88%–95% RH`)
  - `ICF Signal: Artisan Export Cold-Chain Reliability` (scores cross-border refrigerated freight punctuality)

![Signal Studio — Review Queue and Approved Signal Library](./images/readme/04-sonar-signal-studio.png)

---

## 5. Engagement Manager — Worst-First Triage & Explainability

In **Sonar → Engagement**, the left rail ranks every scored creamery worst-first so retention leads spend their first ten minutes on the highest-risk accounts:

- **Driftless Valley Creameries — `29 / 100` (`At Risk`, `Δ -18`)**: Flagged stale after 75 days of inactivity and a missing Q4 cave telemetry feed.
- **Quesería La Mancha Real — `34 / 100` (`At Risk`, `Δ -15`)**: Recency decay on competition entries compounded by 2 unresolved cold-chain incidents.
- **Val d'Isère Alpine Creamery — `92 / 100` (`Healthy`, `Δ +24`)**: Top-ranked cooperative with full Congress attendance, active judging, and zero cold-chain incidents.

Selecting any creamery renders its exact persisted `ScoreFactorContribution` bars and 90-day trajectory on the right.

![Engagement Manager — Triage Workspace and Explainability](./images/readme/05-sonar-engagement-cohorts.png)

---

## 6. Engine Operations — Recompute Telemetry & Audit Trail

In **Sonar → Admin**, platform operators inspect scheduled full-population runs alongside event-driven incremental runs, tracking duration, band moves, Action cost units (`IsExpensive`), and run status:

- **3 `Succeeded` runs** across both active models (`1s–2s` duration, `6` total band moves).
- **1 `PartialSuccess` incremental run** on *ICF Creamery Engagement & Renewal Health* (`7` scored, `2` changed, `0.09 u` cost) capturing the missing Q4 cave telemetry feed for *Driftless Valley Creameries* with `NeutralMidpoint` fallback applied.
- **Governance tab**: Published version timeline and line-by-line `ConfigSnapshotJSON` diffs.

![Engine Operations — Recompute Telemetry](./images/readme/06-sonar-admin-ops.png)

---

## 7. Chief of Staff AI — Conversational Health Intelligence

BizApps Sonar registers an active **`Sonar`** skill on MemberJunction's Chief of Staff agent (`metadata/chief-of-staff-skills/.chief-of-staff-sonar-skill.json`), binding both domain-specific Sonar actions (`Sonar: Find Models`, `Sonar: Describe Model`, `Sonar: Count Population`, `Sonar: Preview Model`, `Sonar: Recompute Model`) and RLS-enforced core read actions (`Get Records`, `Get Record`).

### Sample Executive Prompts

1. *"Give me a concise executive health briefing in markdown bullets of our International Cheese Federation Sonar scoring models: name the active models, call out which creameries dropped into the At Risk band (with exact scores and reasons), and note any PartialSuccess recompute run. Do not modify any records."*
2. *"Compare the factor contributions dragging down Driftless Valley Creameries versus Quesería La Mancha Real and recommend which outreach action should happen first."*
3. *"Which cheesemakers in the ICF Cheesemaker & Affineur Influence Index have the strongest upward momentum over the last 90 days?"*

![Chief of Staff AI Executive Health Briefing](./images/readme/07-chief-of-staff-ai-sonar.png)

---

## 8. Security Model & Multi-Persona Wire Verification

Sonar enforces MemberJunction's entity permissions and Row-Level Security on every GraphQL request and every Chief of Staff `Get Records` tool invocation:

- **Owner (`Claire Dubois`)**: Full read/write across models, factors, scores, transitions, and recompute runs.
- **UI Analyst (`Bianca Fonseca`)**: Read access to active models and scores; cannot publish or mutate governed versions without elevated roles.
- **External User (`Catarina Silva` — `Form Respondent` / `Space Participant`)**: Zero access to `MJ_BizApps_Sonar: Score Models`, `Scores`, or `Score Recompute Runs` over the GraphQL wire (`0` rows leaked).

---

## 9. Live Integration Test Matrix

Run the full live verification suite against your running `MJAPI` instance:

```bash
pnpm run test:integration:live
```

| Check | Pillar | Assertion |
|---|---|---|
| `L1` | Lifecycle CRUD | Creates temporary ICF `ScoreModel`, `Factor`, and `ModelFactor`, verifies GraphQL readback |
| `L2` | Explainability CRUD | Persists `ScoreModelVersion`, `Score`, and `ScoreFactorContribution`, verifies GraphQL readback |
| `L3` | Cleanup | Deletes all temporary integration records cleanly |
| `R1` | Owner Wire Auth | Claire Dubois reads all 3 ICF models, 18 scores, 5 band transitions, and 4 runs over GraphQL |
| `R2` | Analyst Wire Auth | Bianca Fonseca reads active ICF scoring models cleanly over GraphQL |
| `R3` | External Wire Denial | Catarina Silva receives `0` leaked models, `0` leaked scores, and `0` leaked recompute runs |
| `AI1` | Live-LLM Chief of Staff | Executes real LLM Chief of Staff briefing grounded in ICF Sonar facts with `0` DB mutations |
