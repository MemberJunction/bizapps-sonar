---
"@mj-biz-apps/sonar-entities": minor
---

Add all 7 missing PostgreSQL migration counterparts (`V202606121005`, `V202606241200`, `V202606241205`, `V202607142340`, `V202607202300`, `V202607272000`, and native PG `SaveReturnMode = datestamps_only` stored procedures in `V202610171645`) and remove `.pg-parity-allow.json` for 100% PostgreSQL migration parity (0 debt).
