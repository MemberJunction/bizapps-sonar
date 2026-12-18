---
"@mj-biz-apps/sonar-engine": patch
---

A data source with more than one foreign key to the anchor can now be scored. Its `RelationshipPath` may end with a hop that names the foreign key to the anchor, for example `[{"fk":"PersonID"}]` on Orders Event Order Lines, which also has `ShipToPersonID`. Before, such a factor failed with "expected exactly one foreign key … found 2" and its whole model stopped scoring. A hop that lands on the anchor must be the last one, and every column it names must reference the anchor.
