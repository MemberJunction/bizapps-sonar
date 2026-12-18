---
"@mj-biz-apps/sonar-ng": minor
---

Expose three additional compiled Home and dashboard widgets (`SonarPortfolioHealthWidget`, `SonarActiveModelsWidget`, and `SonarRecentMoversWidget`) built exclusively with `@memberjunction/ui-primitives-core/angular`, register them under `MJ: Components` in `metadata/applications/.sonar-application.json`, export their tree-shaking retention hooks from `LoadSonarClient()`, and add unit and DOM test suites.
