---
"@mj-biz-apps/sonar-ng": patch
---

Migrate Sonar Angular user preferences (`CurrentModelService`, `SonarAssistantConversationService`, `SonarOverviewResourceComponent`, and `SonarFactorSmithService`) from browser `localStorage` to `UserInfoEngine.Instance` (`MJ: User Settings`) and remove the disabled `localStorage` version-history seam for clean Web and Desktop/Electron workspace isolation.
