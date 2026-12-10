---
"@mj-biz-apps/sonar-entities": minor
---

Fix SQL Server `Msg 10609` filtered-index creation failure in `V202612081500__v0.9.x__RecordAccess_RLS` (and its PostgreSQL twin) by filtering on the non-computed `AnchorEntityID` column instead of persisted computed `AnchorRecordUUID` columns.
