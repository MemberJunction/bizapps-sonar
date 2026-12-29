---
"@mj-biz-apps/sonar-engine": patch
---

Explicitly type `ScorePersister.write()`'s `RecordSetProcessOptions` literal, update the remaining stale camelCase `maxConcurrency` JSDoc reference, and add regression tests verifying all PascalCase `RecordSetProcessOptions` members (`Source`, `Processor`, `Tracker`, `ContextUser`, `EntityID`, `BatchSize`, `MaxConcurrency`, `Resume`, `OnAfterBatch`), `ArraySource` payload, `OnAfterBatch` progress forwarding, and non-`Completed` run error handling.
