# BizApps Sonar — Built-In Views Guide

> **Five out-of-the-box Data Explorer views covering engagement model governance, traffic-light score heatmaps, band-transition momentum, per-factor signal impact, and recompute engine reliability.**

These views follow MemberJunction's 3-layer Built-In Views Architecture (Layer 2 — BizApp Open App). They are 100% tenant-agnostic, owned by the platform `System` user, pre-approved, and shared read-only with the `UI` role while strictly honoring every viewer's Entity Permissions, Row-Level Security (RLS), and Field-Level Security (FLS).

> **Platform Architecture & Governance:** See MemberJunction's **[`guides/BUILT_IN_VIEWS_GUIDE.md`](https://github.com/MemberJunction/MJ/blob/next/guides/BUILT_IN_VIEWS_GUIDE.md)** for the full 3-layer architecture, ownership model, security guarantees, and authoring standard.

---

## Built-In Views Catalog

Declarative metadata lives in [`metadata/user-views/.builtin-views.json`](../metadata/user-views/.builtin-views.json) with paired `UI`-role permissions in [`metadata/resource-permissions/.builtin-views-permissions.json`](../metadata/resource-permissions/.builtin-views-permissions.json).

| # | Entity | View Name | Modality | Interactive Features Enabled | Business Workflow | Stable View ID |
|---|---|---|---|---|---|---|
| 1 | `MJ_BizApps_Sonar: Score Models` | **Score Models — Scoring & Governance Console** | `Grid` | Sticky count totals, status badges (`Active`, `Draft`, `Paused`, `Archived`), Tabbed Master-Detail expanding into `Model Summary`, `Model Factors`, `Model Versions`, `Score Bands`, `Recompute Runs`, and the live `Sonar: Band Trend` query | Govern concurrent scoring rubrics, audit published snapshot versions and band thresholds, and inspect historical band-mix shifts in one expandable console | `D0972565-6ABE-44F5-B187-0C39B8E9B3B6` |
| 2 | `MJ_BizApps_Sonar: Scores` | **Scores — Engagement & Trend Heatmap** | `Pivot` | `ScoreModel → AnchorEntity × TrendDirection` Pivot with `traffic-light` heatmap shading, `arrows` icons, Avg Score, Avg Delta, Completeness %, and record counts + worst-first drill-down `GridState` expanding into `Score Factor Contributions` | Spot declining cohorts immediately across every scoring model and drill straight into individual records and their factor-by-factor explanations | `48E71680-91B8-49CC-8A7C-53E9DF7D67C9` |
| 3 | `MJ_BizApps_Sonar: Score Band Transitions` | **Score Band Transitions — Upgrades vs. Downgrades** | `Chart` | Daily stacked `Bar` chart contrasting `Improving` vs. `Worsening` transitions with click-to-drill-down triage `GridState` highlighting `Handled = false` alerts | Track daily cohort migration momentum and triage unhandled worsening transitions before accounts churn | `845D49FE-9D87-4044-A659-93972C311D2A` |
| 4 | `MJ_BizApps_Sonar: Score Factor Contributions` | **Score Factor Contributions — Signal Impact Ranking** | `Chart` | Horizontal `Bar` chart ranking factors by average `WeightedContribution` (descending) with data labels + explainability `GridState` showing raw/normalized values, `% of Total`, positive/negative deltas, and `MissingDataApplied` flags | Calibrate factor weights, identify which signals drive score movement most strongly, and catch missing-data fallback rates | `DB02D730-3F30-4579-9B83-E929BD4ECFD3` |
| 5 | `MJ_BizApps_Sonar: Score Recompute Runs` | **Score Recompute Runs — Engine Reliability Matrix** | `Pivot` | `ScoreModel × Status` Pivot with `databars`, `distinct-columns` color scale, `check-warn-x` icons, run counts, records scored, average duration (ms), and cost units consumed + status-badged drill-down `GridState` | Monitor full and incremental recompute health, isolate `PartialSuccess` or `Failed` runs, and manage expensive Action-backed signal cost units | `576EEAD5-22C7-4108-AD02-8DF1D6D73DC0` |

---

## Stable Deep Links

Use these deterministic URLs to link directly to any Sonar built-in view from dashboards, notifications, or internal runbooks:

- **Score Models — Scoring & Governance Console:**
  `/app/data-explorer/Data?entity=MJ_BizApps_Sonar%3A%20Score%20Models&viewId=D0972565-6ABE-44F5-B187-0C39B8E9B3B6`
- **Scores — Engagement & Trend Heatmap:**
  `/app/data-explorer/Data?entity=MJ_BizApps_Sonar%3A%20Scores&viewId=48E71680-91B8-49CC-8A7C-53E9DF7D67C9`
- **Score Band Transitions — Upgrades vs. Downgrades:**
  `/app/data-explorer/Data?entity=MJ_BizApps_Sonar%3A%20Score%20Band%20Transitions&viewId=845D49FE-9D87-4044-A659-93972C311D2A`
- **Score Factor Contributions — Signal Impact Ranking:**
  `/app/data-explorer/Data?entity=MJ_BizApps_Sonar%3A%20Score%20Factor%20Contributions&viewId=DB02D730-3F30-4579-9B83-E929BD4ECFD3`
- **Score Recompute Runs — Engine Reliability Matrix:**
  `/app/data-explorer/Data?entity=MJ_BizApps_Sonar%3A%20Score%20Recompute%20Runs&viewId=576EEAD5-22C7-4108-AD02-8DF1D6D73DC0`

---

## Operational Workflows

### 1. Model & Rubric Governance
Start in **Score Models — Scoring & Governance Console** to audit every active, draft, and paused model. Expand any model row to review its weighted `Model Factors`, immutable `Model Versions`, assigned `Score Bands` (joined via `BandSetID`), recent `Recompute Runs`, and historical `Sonar: Band Trend` day-by-day counts.

### 2. Worst-First Engagement Triage & Churn Prevention
Open **Scores — Engagement & Trend Heatmap** to compare average score, average delta, and data completeness across models and `TrendDirection` (`Up`, `Flat`, `Down`). Click any cell to open the worst-first drill-down grid (`NormalizedScore ASC`), then expand any row to inspect its `Score Factor Contributions`. Pair with **Score Band Transitions — Upgrades vs. Downgrades** to isolate unhandled worsening band drops.

### 3. Signal Calibration & Engine Operations
Review **Score Factor Contributions — Signal Impact Ranking** to evaluate average weighted signal impact and detect frequent `MissingDataApplied` fallbacks. Use **Score Recompute Runs — Engine Reliability Matrix** to track recompute runtime, `PartialSuccess` or `Failed` telemetry gaps, and `CostUnitsConsumed`.

---

## Administrator Controls: Hide, Restrict, or Customize

Every built-in view ships with `IsDefault = false` (preserving each entity's default grid) and grants read-only `View` permission to the `UI` role. Entity Permissions, Row-Level Security (RLS), and Field-Level Security (FLS) always apply to both the primary view and every Master-Detail tab.

Administrators (`User.Type = 'Owner'`) can manage built-in views directly in MJ Explorer:

1. **Turn Off Globally (Hide):** Open the view in **Data Explorer → Configure View → Properties** and set **`IsShared = false`**. The view disappears immediately for non-owner users without deleting its record or breaking future upgrades.
2. **Restrict to Specific Roles:** Open **Configure View → Sharing** (`MJ: Resource Permissions`), remove the `UI` role grant, and assign `View` access only to designated analytics or operations roles.
3. **Customize Safely (`Save As`):** Click **Save As** on any built-in view to create a team-owned copy with custom filters, columns, or Master-Detail panels that will never be overwritten by future release metadata syncs. Optionally unshare (`IsShared = false`) the original built-in view if you prefer only your customized version to appear.
