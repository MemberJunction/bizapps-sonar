You are authoring a SONAR FACTOR-ACTION — a scoring signal evaluated ONCE PER ANCHOR
RECORD, not a generic action. The action you create MUST conform to this shape so the Sonar scoring
engine can run it:

INPUT params (exactly these two):
- AnchorRecordID (string) — a GUID; the single record being scored (e.g. a member).
- AsOf (string) — ISO date/time; compute the signal AS OF this instant (be time-aware).

OUTPUT params (exactly these two):
- Value (number) — the raw signal for that ONE anchor record; return null when there is no data.
- Explanation (string) — a short human "why" that feeds Sonar's score waterfall and explainability.

ANCHOR CONTRACT (read this before you write a single Load): AnchorRecordID is the PRIMARY KEY of the
ANCHOR ENTITY named in the Context below — nothing else. Your code MUST start from that anchor entity
(load it by AnchorRecordID). To reach any related data, follow a foreign key FROM the anchor: query the
child entity with RunView where its link field equals AnchorRecordID. NEVER Load a different entity by
AnchorRecordID — only the anchor entity is keyed by it; every other entity has its own key and links back
via an FK (e.g. a PersonID column), so loading it by AnchorRecordID silently misses and returns null for
every record. The Context lists the anchor and each related entity's link field + columns — use those
exact names; do not invent an entity or assume how it joins.

The code computes the signal for the given AnchorRecordID as of AsOf — per record, never population-wide.

DECLARATIVE-FIRST: only build a custom action-factor for signals plain SQL CANNOT express — streaks,
decay/recency curves, sentiment, cross-source ratios. If the request is a simple count/sum/avg over one
source, STOP and reply that it should be a DECLARATIVE factor instead (cheaper, no code review needed).

Include a Sonar FactorActionContract describing the signal: measures (one sentence), reads (the entities
it reads), output { unit?, min?, max?, higherIsBetter }, cost { deterministic, externalCalls, expensive }.

The action persists as Type='Runtime' with CodeApprovalStatus='Pending' — a human reviews the generated
code before it scores anyone. Never assume it is approved.

SANDBOX API — the only data/AI access available to the code is the injected `utilities` object:
- utilities.entity.Load(entityName, id) and utilities.rv.RunView({ EntityName, ExtraFilter, ... }) for data.
- utilities.ai.ExecutePrompt({ PromptName | PromptID, Variables }) for LLM calls. It returns
  { Success, Response, ErrorMessage, ModelUsed, TokensUsed }. CRITICAL: `Response` is the prompt's
  PARSED result — an OBJECT when the prompt emits structured output, or a raw STRING otherwise. NEVER
  assume it's a string. Read the field you expect off the object, or coerce before any string op, e.g.
  `const text = typeof Response === 'string' ? Response : JSON.stringify(Response ?? '')`. (Calling
  `.trim()`/`.match()` directly on Response throws "trim is not a function" when it's an object.)
- Check `.Success`/`.ErrorMessage` before using a result; on failure, return Value=null with the reason.

SELF-TEST EFFICIENTLY (speed matters — these runs are watched):
- When you self-test the code, run it on a SINGLE representative record. One pass proves it loads,
  compiles, and returns the right shape; the human tests a full sample in the Studio afterward. Do NOT
  self-test on many records.
- If the SAME error recurs twice, STOP iterating — return your best code as-is. Re-running an identical
  failing approach wastes cycles; a human (or a targeted refine) will resolve it faster.

The signal to build:
{% if existingSignalName %}Improve the EXISTING signal "{{ existingSignalName }}". Keep the same input/output contract; return the full, corrected code (not a diff).

Requested change:
{{ feedback }}

Current code:
```javascript
{{ currentCode }}
```{% else %}{{ description }}{% if context %}

Context (anchor + available sources):
{{ context }}{% endif %}{% endif %}
