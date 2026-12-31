# @mj-biz-apps/sonar-core-entities-server

## 7.2.0

### Patch Changes

- Updated dependencies [17ba009]
  - @mj-biz-apps/sonar-entities@7.2.0

## 7.1.0

### Patch Changes

- @mj-biz-apps/sonar-entities@7.1.0

## 7.0.0

### Major Changes

- ca6b819: Release v7.0.0 targeting MemberJunction 6.3 (`>=6.3.0-edge.4 <6.4.0`), including Slice 7B RecordAccess RLS, PostgreSQL migration parity, Chief of Staff AI skill, dashboard widgets, and consolidated `v7.0.x` metadata sync.
- 31a7cdc: Graduate Sonar from 0.x to 1.0.0 for the `lts/6.1` release line (MJ `>=6.1.5 <6.2.0`). Each release line carries its own app major so hosts stay on their MJ minor's line without crossing into a newer line.

### Minor Changes

- 7ec598b: Adopt MJ Core Record Access & Hierarchy RLS framework (Slice 7B): declarative EntityAccessPolicy metadata for ScoreModel owner/workspace isolation and child ParentInherit, persisted AnchorRecordUUID on Score and ScoreHistory, dual-DB triggers, atomic backfill, and Native/Native RLS filters.

### Patch Changes

- 332ec09: Close three permission/validation/injection gaps:

  - The Factor promotion gate now GUID-gates and escapes the client-supplied `ActionID` before interpolating it into the `MJ: Actions` lookup's `ExtraFilter` — the gate runs in `Save()`/`ValidateAsync` before field-type validation, so a crafted non-GUID value could previously reach the filter text verbatim; a non-GUID ActionID is now a confirmed `blocked` without any query (same posture as publishLock).
  - A population filter's related-exists leaf now passes the same security gate the factor compiler applies to every table its SQL can touch: the related entity must be a business entity (never `__mj`/Sonar-internal) and the calling user must hold Read permission on it, because the subquery reads the related BASE TABLE inside a RunView `ExtraFilter`, where RunView enforces permissions only on the anchor entity.
  - `Sonar: Test Signal` now validates `TargetActionID` with `isGuid()` up front before loading the target `MJ: Actions` record, matching sibling Sonar actions.

- 8a36e05: Permission-gate the factor compilation and action execution paths. The compiled (raw-SQL) factor read path now verifies, before any SQL is built, that the anchor entity, every join-hop entity, and the leaf entity are business entities (the same `isBusinessEntity` scope the pickers use) AND that the calling user holds Read permission on each — the compiled path applies neither entity permissions nor RLS at query time, so the compiler is where the check must live. The engine's action runner refuses to execute a Runtime action that is not Active with Approved code, failing the factor's run loudly. `Sonar: Test Signal` now requires Update rights on `MJ: Actions`, only accepts Runtime signals, and refuses Rejected code. `Sonar: Update Prompt` verifies the target template content actually belongs to an AI prompt's template before writing. `Sonar: Cancel Factor Job` only lets the user who started a run cancel it. Interpolated-ID `ExtraFilter`s in the publish-lock helpers, `ScoreModelEntityServer`, and `ScorePersister` are now escaped, and the dev/test scripts read database credentials from `DB_*` environment variables instead of committed literals.
- 548fdf8: Add shared `SonarEngineBase` (`BaseEngine` + `BaseSingleton` + `@RegisterForStartup`) for bounded Sonar configuration/taxonomy caching with active `ProviderToUse`, RLS-aware `CacheLocal`, `CanRead` gating, `ObserveProperty` streams, and O(1) lookup helpers; collapse unbatched `RunView` waterfalls and N+1 loops into `RunViews` batches with `ResultType: 'simple'` + `Fields`; replace raw SQL subquery in `ScorePersister` with RLS-safe two-step chunked reads; and document the 5-Rule BizApps Performance & Caching Standard in `CLAUDE.md` and `AGENTS.md`.
- Updated dependencies [da887f9]
- Updated dependencies [465426b]
- Updated dependencies [ca6b819]
- Updated dependencies [dc8d240]
- Updated dependencies [03cb5ef]
- Updated dependencies [7ec598b]
- Updated dependencies [31a7cdc]
- Updated dependencies [e9cacf6]
- Updated dependencies [548fdf8]
  - @mj-biz-apps/sonar-entities@7.0.0

## 0.7.0

### Minor Changes

- 0137630: **The app is now called "Sonar"** (it was "BizAppSonar"). This is a declarative metadata change in `metadata/applications/.sonar-application.json`. It keeps `Path` at `bizappsonar` and sets `AutoUpdatePath: false`, so `/app/bizappsonar` links keep working: `MJApplicationEntityServer` would otherwise re-derive the path from the new name on save. It reaches installs through the release `Metadata_Sync` seed, like any other metadata change. Bump level is minor because this changes shipped metadata.

  **Population filters can test for a related record.** A `ScoreModel.PopulationFilter` leaf may now name another entity instead of a field. For example, `{ "relatedEntity": "MoreCheese: Member Profiles", "operator": "exists" }` scores only People that have a member profile. `notexists` is the inverse, an optional `filter` narrows the related rows by their own (base-table) columns, and `foreignKey` picks the FK when the related entity has several. It follows the factor leaf's rule: exactly one foreign key to the anchor, so an ambiguous relationship fails rather than guessing. It compiles to an uncorrelated `[PK] IN (SELECT fk … WHERE fk IS NOT NULL …)`, which is safe inside RunView's unaliased ExtraFilter and NULL-safe for `notexists`. A factor's `FilterExpression` rejects the leaf with a clear error. Anchors that drop out of the population lose their scores on the next recompute (existing population-exit behaviour). The Model Builder shows such a filter read-only, with a note, so the visual builder can't silently drop the condition. No schema change.

  **A publish no longer commits outside the caller's transaction.** Publishing (Draft→Active) snapshots a `ScoreModelVersion`, demotes the prior version and repoints the model. It used to do this through its own TransactionGroup, which commits independently. A `mj sync push` that failed after an activation therefore rolled back everything except the publish, leaving a model pointing at a version whose configuration no longer existed. The three writes now run in `RunInEntityTransaction` on the model's own provider. That joins an in-flight transaction as a savepoint, so a failing caller takes the publish with it and a failing publish rolls back only itself. The snapshot reads use the same provider, so they see the caller's uncommitted rubric.

- 9d0f2a6: Ship the v0.7.0 release metadata seed, `V202610110200__v0.7.x__Metadata_Sync.sql`, generated by `mj sync push` against MJ core v6.1.5 plus Sonar's shipped migrations. It carries what `metadata/` changed since v0.6.0 and no migration delivered: the app rename to "Sonar" (`AutoUpdatePath` off, so `Path` stays `bizappsonar`), user-search curation on Sonar's 14 entities and two Score Models fields (search stays on only for Score Models, and AutoUpdate is off so CodeGen keeps the choice), and the current `Sonar: Count Population` description. `metadata/prompts/.sonar-prompts.json` now carries the column hint that V202607211300 added to the authoring agent's prompt. Without it, the push writes the prompt's stale `TemplateText` back over that row. Bump level is minor because the release adds a migration.

### Patch Changes

- 0bb1845: Require MemberJunction `^6.1.5` (was `^6.1.0-edge.4`). The lockfile pinned `@memberjunction/ng-filter-builder@6.1.0-edge.5`, which predates the `CreateEmptyFilter` / `IsCompositeFilter` exports the model builder uses, so `build-only` failed on `next`. `mj-app.json`'s `mjVersionRange` moves to `>=6.1.5 <7.0.0` to match.
- d8e6f55: Migrate the repository to pnpm (pnpm@10.33.0, pnpm-lock.yaml, pnpm-aware CI and release scripts) and remove the private MJAPI/MJExplorer dev harness, matching the bizapps family baseline. No runtime code in the published packages changes.
- fb306cf: Ship metadata the way MJ and the other Open Apps do: PRs carry declarative JSON under `metadata/` only, and the build engineer generates one consolidated `Metadata_Sync` migration per release. The per-PR content-hash manifest (`migrations/metadata-seed.manifest.json`, `pnpm run seed:manifest`) and the `changes.yml` metadata↔migration tripwire are retired, so metadata-only PRs are no longer red. `publish.yml` now runs the release-readiness gates ported from bizapps-common (`check:release-seed`, `check:seed-cadence`), so a release whose metadata is ahead of its seed fails before anything is published. The distribution gate keeps its placeholder check for both dialects and teardown. Tooling and docs only; no runtime code in the published packages changes.
- Updated dependencies [0bb1845]
- Updated dependencies [d8e6f55]
- Updated dependencies [fb306cf]
- Updated dependencies [9d0f2a6]
  - @mj-biz-apps/sonar-entities@0.7.0

## 0.6.0

### Minor Changes

- 47bb942: Extracted server-side correctness fixes from #40: the authoring agent can finally set `ModelFactor.MissingDataPolicy` (before this, no surface ever wrote it, so every no-data anchor silently scored worst-possible on sparse signals — Zero by default), `Sonar: Bind Signal To Model` gains a `MissingDataPolicy` param, score bands must tile the model's scale to publish (band-coverage gate), and an inverted band range is rejected at save. The Angular half of #40 (builders/planner UI) is carried by #50.
- 5ab10ae: Make Sonar compatible with MemberJunction 6.1.0-edge.4.

  Every `@memberjunction/*` dependency, peer dependency and root override moves
  from `5.45.0` / `^5.45.0` to `^6.1.0-edge.4` (74 references across all
  package.json files), and `mj-app.json` `mjVersionRange` widens from
  `>=5.45.0 <6.0.0` to `>=6.1.0-edge.4 <7.0.0`.

  This unblocks tenants on MJ 6.x, where the previous pins caused `npm ci` to
  fail with ERESOLVE against the 5.x peers and `mj app install` to hard-reject
  the manifest on its version range.

  No Sonar source changes were required — the MJ 5.45 to 6.1 delta was
  additive across every API this app consumes (`Metadata`, `BaseEntity`,
  `RunView`, `actions-base`, `ng-base-forms` and the other Angular surfaces).
  All 189 unit tests and the full Turborepo build pass against 6.1.0-edge.4.

  The caret pin (`^6.1.0-edge.4`) rather than an exact pin lets tenants pick up
  6.x patch and minor releases without a Sonar republish.

### Patch Changes

- Updated dependencies [5ab10ae]
  - @mj-biz-apps/sonar-entities@0.6.0

## 0.5.0

### Patch Changes

- @mj-biz-apps/sonar-entities@0.5.0

## 0.4.1

### Patch Changes

- @mj-biz-apps/sonar-entities@0.4.1

## 0.4.0

### Minor Changes

- b0ec9d3: Sonar Authoring Agent reliability: validate authored factors (data source + aggregate field), clearer compiler error, higher iteration limits.

  - **Factor authoring is validated against the real schema.** `Sonar: Build Model` and `Sonar: Create Factor` created declarative factors even when (1) no data source was resolved — yielding orphaned factors (`SourceRelatedEntityID = NULL`) — or (2) a column-referencing field (`aggregateFieldName` or `dateField`) wasn't a real column on the source entity (weak models hallucinate names like `TotalAmount` for a `TotalGross` column, or `duration_days` for a column that doesn't exist). Both cases only surfaced at compile/recompute time. Both actions now reject them up front with actionable errors (valid source aliases / valid columns), so the agent self-corrects in-run instead of shipping an uncompilable model. (FilterExpression is free-form SQL — left to the engine, not column-parsed.)
  - **Prompt hint.** The agent's system prompt now tells it to take the exact `aggregateFieldName`/`dateField` from the columns `Sonar: List Related Entities` returns, never invent one — so it leans on the new column data deliberately. Delivered as a forward migration (SQL Server + PG) patching the seeded `TemplateContent`; the frozen seed is untouched.
  - **Column visibility for the agent.** `Sonar: List Related Entities` now returns each candidate source's `columns` (name + type + a `numeric` flag), so the agent picks a real `aggregateFieldName` from the list instead of guessing one — attacking the hallucination at the source (proactive), where the validation above is the reactive backstop.
  - **Clearer FactorCompiler error.** A model-owned factor with no source now reports "no data source — link it to a model related entity," instead of the misleading "library factors not supported yet" (which properly refers only to shared `ScoreModelID = NULL` factors).
  - **A bound, code-approved signal no longer blocks publishing.** `Sonar: Bind Signal To Model` only proceeds when the signal's code is Approved (or it's a trusted codebase action), but it created the ActionBacked factor at `PromotionState='Draft'` — and the model publishability gate rejects any un-Approved action factor. So a signal you fully approved in the Studio still couldn't be published, with a confusing block. The bound factor is now born `PromotionState='Approved'`, since the code approval it already required IS the factor's promotion gate.
  - **Signal Studio signals are now bound to an anchor.** Custom (code-backed) signals were commissioned with only a text description — ActionSmith never knew which entity `AnchorRecordID` belonged to, so it guessed and authored code that `Load`ed the wrong entity by the wrong key (e.g. loading Member Profiles by a Person id → null for every record). The commission form now requires picking the anchor the signal scores, and the kickoff hands ActionSmith that anchor's schema (the anchor entity, its related sources, and each one's link field + columns) as Context. The factor brief spells out the contract: `AnchorRecordID` is the anchor entity's primary key; start from the anchor and reach related data by following its foreign keys, never by loading another entity by `AnchorRecordID`.
  - **Higher agent run limits (12/18 → 36/64).** Real, MoreCheese-scale authoring legitimately exceeds 12 Loop iterations; runs were aborting at the cap mid-authoring (verified in AIAgentRun logs). Delivered as forward migrations (SQL Server + PG); the seed stays frozen.

### Patch Changes

- Updated dependencies [b0ec9d3]
  - @mj-biz-apps/sonar-entities@0.4.0

## 0.3.0

### Minor Changes

- 744778a: Move the Sonar Authoring Agent tool-surface seed (AIAgentAction links) out of the released seed migration and into a new forward migration, to fix the v0.2.0 -> v0.3.0 upgrade path.

  The agent-tools fix (#24) and its ordering fix (#27) had edited `V202607142340__…_Seed_App_Metadata.sql`, which shipped in v0.2.0. Editing an applied migration changes its Flyway checksum: a fresh install works, but a v0.2.0 -> v0.3.0 upgrade fails validation (checksum mismatch) — and even relaxed, Flyway never re-runs an applied version, so the links would never reach the upgraded install. The seed is now restored byte-for-byte to its v0.2.0 content, and the idempotent AIAgentAction block lives in `V202607202300__v0.3.x_Agent_Tool_Surface.sql`. Running after the seed, the Actions it FK-references already exist (no ordering hazard), and `WHERE NOT EXISTS` makes it safe for fresh installs, upgrades, and re-runs. The seed-lint now checks links across all migrations in execution order.

- 2ca57ac: Wire the Sonar Authoring Agent to its action tool surface so fresh `mj app install` seeds a working agent.

  The agent shipped with zero `AIAgentAction` links, so the Loop runtime built an empty toolbox and every action call (e.g. `Sonar: Find Models`) reported "unavailable". Root cause: `metadata/agents/.mj-sync.json` allow-listed only `MJ: AI Agent Prompts` under `pull.relatedEntities`, so mj-sync silently dropped the agent's action links; the empty snapshot generated an empty seed, and `mj app install` (migrations only, never `metadata/`) shipped the gap to every installer.

  - **`.mj-sync.json`:** add `MJ: AI Agent Actions` to the capture allowlist (root cause fix).
  - **`.sonar-agent.json`:** restore the 22 action links (all Sonar tools except `Run Authoring Agent`) to the agent snapshot.
  - **Seed migration:** idempotent `INSERT ... WHERE NOT EXISTS` so fresh installs seed the agent's tools.

- a38ee7c: PostgreSQL parity for the Sonar Authoring Agent tool surface.

  The PG baseline seeds the agent and all 23 actions but zero AIAgentAction links, so a Postgres install got a toolless agent — the same bug #24 fixed for SQL Server, on the other platform. Adds `migrations-pg/V202607202301__v0.3.x_Agent_Tool_Surface.pg.sql` with the 22 links (agent + action IDs are seed-hardcoded, identical across dialects; idempotent WHERE NOT EXISTS; runs after the baseline so the FK-referenced actions exist). The seed-lint now validates BOTH migrations/ (SQL Server) and migrations-pg/ (PostgreSQL). Verified end-to-end on a fresh MJ-core-on-Postgres-17: full baseline + queries + agent-tools applied clean, agent has 22 tools, 0 orphan FK links.

- 7c38f38: Bring the 3 Overview stored Queries (Band Trend / Band Flows / Score Movers) to PostgreSQL, closing the parity gap documented in the PG baseline.

  These queries' bodies were T-SQL and were deliberately excluded from the PG baseline (`B202607171700`), so a Postgres install had broken Overview analytics while everything else worked. New incremental migration `migrations-pg/V202607201200__v0.3.x_Overview_Queries.pg.sql` seeds all three (Query + parameters + fields + query-entities) with PostgreSQL-dialect SQL and the PostgreSQL `SQLDialectID`. Idempotent (`INSERT ... ON CONFLICT DO NOTHING`). SQL Server is unchanged.

  Entity foreign keys (`QueryEntity.EntityID`, `QueryField.SourceEntityID`) are resolved by entity **Name** via subquery, not hardcoded id — the Sonar entity IDs differ between the SQL Server seed and the PG baseline (CodeGen minted fresh ids on PG), so a literal id would FK-violate on a PG install. Names are stable across both.

- e0894b0: Fix a fresh-install failure introduced by the agent tool-surface seed (#24): the `AIAgentAction` insert block was placed right after the agent/prompt seeding, but the `Sonar:` Action rows it references (via the enforced `ActionID` foreign key) aren't created until later in the same migration. On an already-populated dev DB the actions existed so it passed, but on a clean `mj app install` the block ran first and hit a FK violation, aborting the whole seed.

  Moved the block to the end of the seed migration (after all agents and actions are created) with a placement-guard comment. Verified: a from-scratch FK-ordering repro fails in the old order and succeeds in the new order.

- 8c46c2b: Add PostgreSQL install support, following the bizapps family convention (bizapps-common, issues, tasks, forms all ship `migrations-pg/`).

  - **`migrations-pg/B202607142340...` one-shot baseline** (`B…__Schema_and_Tables.pg.sql`): the full `__mj_BizAppsSonar` schema + CRUD functions + views + triggers + entity registration + app-level seed (score bands, time windows, 23 actions, remote op, authoring agent), extracted from a post-codegen + post-seed PostgreSQL database (CodeGen's fixed point). Installs one-shot via `mj migrate` alone — verified on a fresh PG core (14 tables, 42 functions, 14 views, 14 registered entities, full seed) with no `mj codegen` step.
  - **`mj:migrate:convert` / `mj:migrate:pg`** scripts wired into package.json.
  - **Known gap:** the 3 Sonar Overview stored Queries are T-SQL and are not yet ported to PostgreSQL (documented in the baseline header); PG rewrites are a follow-up.

### Patch Changes

- Updated dependencies [744778a]
- Updated dependencies [2ca57ac]
- Updated dependencies [a38ee7c]
- Updated dependencies [7c38f38]
- Updated dependencies [e0894b0]
- Updated dependencies [8c46c2b]
  - @mj-biz-apps/sonar-entities@0.3.0

## 0.2.0

### Minor Changes

- b3ed75b: Open App release readiness: make Sonar cleanly installable via `mj app install`.

  - **Seed migration.** `mj app install` runs migrations only (it does not process `metadata/`), so a clean install previously got the schema but no app-level config. Added `V202607142340__v0.1.x_Seed_App_Metadata.sql` seeding all 182 app-metadata records (score band sets/bands, time windows, 23 actions + params + result codes, 3 queries, 1 remote operation, and the Sonar Authoring Agent). Verified end-to-end on a fresh core.
  - **Portable AI model.** The authoring agent ships without a pinned model (`RequireSpecificModels=0`), so it runs on whatever AI model the host has configured instead of a hardcoded vendor.
  - **Caret peer ranges.** MJ peer dependencies moved from exact `5.45.0` to `^5.45.0` across all packages, so the app installs against any compatible `5.45.x`+ host without forcing a duplicate MJ install.
  - **Honest version range.** `mjVersionRange` corrected to `>=5.45.0 <6.0.0`, the version Sonar was actually built and verified against.

### Patch Changes

- 7faa852: Add Action-backed factors to the engine (the escape hatch, plan §5.2/§7.2): a factor whose value is produced by an MJ Action instead of set-based SQL, behind the same `IFactorEvaluator` seam so scoring/normalization/explainability never branch on factor kind. Plus the `Exists` / `Recency` declarative aggregations.

  - `ActionFactorEvaluator` (pure, unit-tested via an injected `ActionRunner`) — PerRecord execution with a bounded-concurrency pool and per-record error isolation (a per-anchor failure = no-data, not a dead run). `actionRunner.ts` is the one I/O seam (wraps `ActionEngineServer`).
  - Promotion gate: an Action-backed factor must be `PromotionState='Approved'` to move PERSISTED scores (recompute); a no-persist preview runs un-approved drafts so authors can test first.

  **⚠ SCALE CEILING — read before running action factors on real populations.** An Action-backed factor fires **one Action call per anchor** (PerRecord; MJ has no batch RunAction). Once full-population scoring is in, a model with an LLM-/external-API-backed factor makes **N = entire population** calls per recompute (10k members ⇒ 10k calls). The concurrency cap bounds _parallelism only_ — **not total cost or latency**. Cross-run result caching (`CacheTTLSeconds`), `IsExpensive` budgeting, and rate limiting are **NOT implemented yet**. The orchestrator now emits a loud `LogStatus` when a single action factor's fan-out exceeds `ACTION_FACTOR_POPULATION_SOFT_CAP` (1000), so an expensive run can't happen silently — but treat that as a warning, not a guard. **Do not run external-API/LLM action factors against large non-demo populations until a real budget/cache guard lands.** (Combined with the inline-`IN`-list ceiling from the scoring-pipeline PR, an action-backed model has two independent scale limits to clear before it's production-safe.)

  **Review follow-ups (this revision):**

  - **Publish-time governance gate (#2):** `ScoreModelEntityServer.validatePublishable` now blocks publishing a model whose rubric contains a non-Approved Action-backed factor. Previously such a model could publish and then throw on _every_ persisted recompute (the engine requires Approved action factors), surfacing the failure at run time instead of publish time. This keeps the two consistent: if it published, a recompute won't fail the whole run on an un-promoted action factor. **All-or-nothing is intentional** (matches the engine) — silently excluding an un-approved factor would change the model's scoring behind the operator's back; the gate is loud, not lossy.
  - **Configurable `asOfParam` (#4):** the as-of input name is no longer hardcoded `"AsOf"` — it's read from `ActionParamsJSON.asOfParam` (default `"AsOf"`), alongside `anchorParam`/`outputParam`. A bound Action must declare this input.
  - **Output coercion contract (#5):** the Action output → numeric raw value mapping is now an explicit, unit-tested `coerceOutput`: number passthrough (NaN/Infinity → null), boolean → 1/0 (Exists-style), **empty/whitespace string → null = no-data** (not a hard 0 — it now falls to the missing-data policy), other non-numeric → null.
  - **Merge-order coordination with the full-population scoring PR (#3):** that PR changed `score(spec, factors)` → `score(spec, factors, population)` and added missing-data fields to `WeightedFactor`, editing the same `buildWeightedFactors`/`computeForModel` this PR touches. Merged `next` in: the resolution preserves BOTH the missing-data threading (per-factor `missingDataPolicy`/`outputMin`/`outputMax`, 3-arg `score`) AND this PR's `requireApprovedActionFactors` gate + cost-ceiling warning in the same loop. The integration test (`actionFactor.test.ts` → "action factor + missing-data policy → scoring") now asserts the actual `MissingDataPolicy` (Zero fills 0 in-denominator; Exclude drops the factor from the anchor's denominator).

- d6b2726: Add the ScoreModel server-side lifecycle hooks (plan §5 — published versions are immutable):

  - `ScoreModelEntityServer` — server subclass registered over `MJ_BizApps_Sonar: Score Models` (loads after `sonar-entities` so the server subclass wins `@RegisterClass` priority).
  - **Publishable validation** (`ValidateAsync` / `validatePublishable`) — cross-record checks that run only on the server, enabled via `DefaultSkipAsyncValidation = false`: a model can't publish without bound factors and a band set.
  - **Publish snapshot** (`Save` / `publishWithSnapshot`) — on the publish transition, snapshots the full model config (bound factors + rubric) into a new immutable `ScoreModelVersion`, assigns the next version number, and stamps the version so recomputed scores are reproducible and auditable.

  **Review follow-up:** make the publish path's validation genuinely gate the commit. `publishWithSnapshot` now calls `ValidateAsync()` **up front** (before building the snapshot or queuing any version rows) and bails on failure, and the final `super.Save()` result is **checked** so `tg.Submit()` only runs when the model actually saved — removing the partial-commit hazard (queued demote/version insert committing despite a failed/invalid model save) and matching the documented "validate before snapshot" behavior.

  **Publish-lock hardening (re-review follow-up):**

  - The ScoreModel hub guard is now an **editable-while-published allowlist** rather than a frozen-field blocklist (`EDITABLE_WHILE_PUBLISHED_SCORE_MODEL_FIELDS` in `publishLock.ts`). Any field not on the allowlist — including `IsCalibrated`, `AsOfStrategy`, `TrendWindowDays`, and any scoring column added later — is locked by default while a model is Active/Paused, flipping the failure mode from "silently editable" to "safe by default". The decision is extracted into a pure, unit-tested `isScoringEditBlocked()`.
  - **Query-error posture made asymmetric (the better resolution).** A status query can fail transiently; the predicate now distinguishes a confirmed `unlocked` from an `unknown` (query-failed) and resolves them per call site: the **hard `Save()`/`Delete()` path fails CLOSED** (`isModelConfigWriteBlocked` / `isBandSetConfigWriteBlocked` — `unknown` blocks the write, since a silent config drift on a published model is unrecoverable while a wrongly-blocked write is a recoverable retry), and the **cosmetic `ValidateAsync` message path stays fail-OPEN** (`isModelConfigLocked` / `isBandSetConfigLocked` — `unknown` shows no lock message, so a transient blip never flashes a misleading "unpublish to edit"). Rationale recorded inline at the predicate; both paths unit-tested.

- 069db79: Upgrade all `@memberjunction/*` dependencies to exact `5.45.0` (latest), moving Sonar onto the current MemberJunction platform.

  **Requires the database core to be at MJ 5.45.** Packages and the `__mj` core schema must match — the server generates its GraphQL from DB metadata and the AI engine reads agent config from core tables. Bring a database up with:

  ```
  mj migrate --tag v5.45.0        # __mj core -> 5.45 (Skyway baseline + delta)
  mj migrate --schema __mj_BizAppsSonar --dir ./migrations   # Sonar app schema
  mj codegen                      # register entities, build views/sprocs
  ```

  Notes:

  - **Exact pins, not caret** — MJ publishes exact sibling versions, so a single `^` cascades the whole tree (and creates nested dual-core copies). Every `@memberjunction/*` is `"5.45.0"`.
  - Verified end-to-end against a freshly-provisioned 5.45 database (clean boot with no metadata skew, all surfaces render, copilot agent runs and replies).
  - Supersedes the interim 5.41.0 alignment (which matched an older demo DB). 5.45 is the current platform; the DB is migrated forward to match rather than pinning packages back.

- a17f774: Enforce the publish-lock as a backend invariant on Sonar config entities.

  Once a ScoreModel is published, its scoring config is frozen into an immutable ScoreModelVersion snapshot. Editing the model's factors, data sources, or bands afterward would silently drift the live config away from the snapshot every Score references. The Explorer UI already hides those edits behind an "unpublish to edit" gate, but that's a UI-only courtesy — a script, the API, or an agent can still write straight to the entities.

  Four server-side entity guards (`@RegisterClass` subclasses overriding `ValidateAsync` + `Delete`) make the lock a real invariant:

  - `FactorEntityServer`, `ModelFactorEntityServer`, `ModelRelatedEntityEntityServer` — create/edit/delete blocked while the owning model's config is locked (keyed on `ScoreModelID`). Shared library factors (null `ScoreModelID`) are never locked.
  - `ScoreBandEntityServer` — blocked while any locked model uses the band's set (bands have no direct model link, so it keys on "is this band set used by a locked model").

  "Locked" = the model has a published snapshot and isn't being actively rebuilt — Status Active or Paused. Draft (still being built) and Archived (retired) stay editable. Shared existence-query helpers live in `publishLock.ts`.

- Updated dependencies [86a6697]
- Updated dependencies [069db79]
- Updated dependencies [b3ed75b]
- Updated dependencies [d13067b]
  - @mj-biz-apps/sonar-entities@0.2.0
