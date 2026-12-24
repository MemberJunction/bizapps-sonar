---
"@mj-biz-apps/sonar-entities": minor
---

Add five Layer 2 built-in Data Explorer views (`metadata/user-views/.builtin-views.json`) with paired `UI`-role `MJ: Resource Permissions` (`metadata/resource-permissions/.builtin-views-permissions.json`) and domain documentation (`docs/BUILT_IN_VIEWS.md`):

- **Score Models — Scoring & Governance Console** (`Grid` Master-Detail expanding into `Model Factors`, `Score Model Versions`, `Score Bands`, `Score Recompute Runs`, and the live `Sonar: Band Trend` query)
- **Scores — Engagement & Trend Heatmap** (`Pivot` traffic-light heatmap with directional arrows and worst-first drill-down Grid expanding into `Score Factor Contributions`)
- **Score Band Transitions — Upgrades vs. Downgrades** (`Chart` daily stacked bar comparing `Improving` vs. `Worsening` transitions with unhandled-alert drill-down Grid)
- **Score Factor Contributions — Signal Impact Ranking** (`Chart` horizontal bar ranking factors by average `WeightedContribution` with explainability Grid)
- **Score Recompute Runs — Engine Reliability Matrix** (`Pivot` with per-column data bars, status icons, records scored, average duration, and cost units)
