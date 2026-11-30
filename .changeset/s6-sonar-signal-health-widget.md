---
"@mj-biz-apps/sonar-ng": minor
---

Add `SonarSignalHealthWidgetComponent` (`@RegisterClass(BaseDashboardPart, 'SonarSignalHealthWidget')`) implementing `WidgetHostProps` and `WidgetDiscoveryMetadata` (`home`, `dashboard`, `mobile`, and `tray` surfaces, `icon: 'fa-solid fa-signal'`, `sourceApp: 'Sonar'`) composed strictly from `@memberjunction/ui-primitives-core/angular`, exported from `public-api.ts` and retained in `LoadSonarClient()`.
