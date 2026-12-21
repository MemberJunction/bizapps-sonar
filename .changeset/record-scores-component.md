---
"@mj-biz-apps/sonar-ng": minor
---

Add `<sonar-record-scores>`, a standalone component that shows every live model's score for one record of any anchor entity, each card expandable to its "Why this score" breakdown. Sonar doesn't place it on any form itself; a host app that knows its anchor entities wraps it in a form-panel contribution (MJ forms architecture). The breakdown is now one shared `<sonar-score-breakdown>` component, which the Engagement Manager drill-down also uses.
