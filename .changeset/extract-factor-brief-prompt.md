---
"@mj-biz-apps/sonar-actions": patch
---

Deduplicated the `FACTOR_BRIEF` authoring prompt into a single declarative `MJ: AI Prompts` record (`metadata/prompts/.sonar-factor-brief-prompt.json` + `metadata/prompts/templates/sonar-factor-brief.template.md`). All three ActionSmith-backed actions (`SonarAuthorFactorAction`, `SonarStartFactorJobAction`, and `SonarRefineFactorActionAction`) now load and render it via the shared `loadActionSmithAndFactorBrief` helper using `TemplateEngineServer` with `autoescape: false`, preserving every rule from both prior copies and removing the duplicate `loadActionSmith` helper from `SonarAuthorFactorAction`.
