# GENERAL RULE
Don't say "You're absolutely right" each time I correct you. Mix it up, that's so boring!

# Sonar Development Guide

This repository is **Sonar**, a configurable engagement-scoring engine built as a **MemberJunction Open App** on top of the [MemberJunction](https://github.com/MemberJunction/MJ) platform. It owns the `__mj_BizAppsSonar` database schema and lets operators define any number of concurrent scoring models — anchor entity, factors, rubric, bands — entirely as data, with explainable score output and an action layer.

**Read [`/plans/plan.md`](plans/plan.md) before doing schema or engine work** — it contains the full data model design (§5), the scoring engine pipeline (§6), and the package layout (§4.5). [`/plans/README.md`](plans/README.md) is the executive summary.

## Packages

| Package | Tier | Holds |
|---|---|---|
| `sonar-engine` | server | ScoringEngine, FactorCompiler, NormalizationEngine, RecomputeOrchestrator |
| `sonar-actions` | server | Hand-authored Actions (the seam the UI and agents call) + CodeGen'd action subclasses |
| `sonar-server` | server | GraphQL resolvers, class registrations, server bootstrap |
| `sonar-entities` | shared | CodeGen'd entity subclasses + Zod schemas (`src/generated/`, never hand-edit) + shared `SonarEngineBase` (`src/engine/SonarEngineBase.ts`) |
| `sonar-ng` | client | Angular surfaces (Overview, Model Builder, Signal Studio, Engagement Manager) |

`mj-app.json` declares which tier each package installs into. That declaration is load-bearing — see CRITICAL RULE 7.

---

## CRITICAL RULES - VIOLATIONS ARE UNACCEPTABLE

### 1. NO COMMITS WITHOUT EXPLICIT APPROVAL
- **NEVER run `git commit` without the user explicitly asking you to**
- **Each commit requires ONE-TIME explicit approval** - don't assume ongoing permission
- **NEVER ask to commit** - wait for the user to request it
- **ONLY commit what is staged** - never modify or add to staged changes
- **NEVER commit work-in-progress** that isn't staged by the user

### 2. NO `any` TYPES - EVER
- **NEVER use `any` types in TypeScript code**: no `as any`, no `: any`, no `<any>`, no `unknown` as a lazy alternative
- **ALWAYS ask the user** if you think you need one
- **Why**: MemberJunction has strong typing throughout — there's always a proper type available

### 3. NO MODIFICATIONS TO MERGED PRs
- **NEVER update title/description of merged PRs** without explicit approval each time

### 4. ANGULAR COMPONENTS
- **Follow the pattern already used in the package you're editing.** Sonar's UI is NgModule-declared in `custom/custom-forms.module.ts`, so those components must set `standalone: false` explicitly (Angular 21 defaults to standalone).
- Standalone is fine for genuinely new leaf components (dialogs, small widgets) and lazy-loaded routes; declare their deps in `imports`.
- **Never mix within a single component** — it is either standalone or module-declared.
- **New code uses `@if`/`@for`/`@switch`** (not `*ngIf`/`*ngFor`) and **`inject()`** (not constructor injection).
- Any user-facing UI work is additionally governed by [`packages/Angular/CLAUDE.md`](packages/Angular/CLAUDE.md).

### 5. NO RE-EXPORTS BETWEEN PACKAGES
- **NEVER re-export types, classes, or interfaces from other packages**
- **ALWAYS** import directly from the source package that defines them

### 6. USE BaseSingleton FOR ALL SINGLETONS
- **NEVER use manual `static _instance` singleton patterns** — always extend `BaseSingleton<T>` from `@memberjunction/global`

### 7. DOMAIN LOGIC RUNS SERVER-SIDE, AND TRAVELS AS DATA
- **Anything a score, a targeting rule, or a play acts on is domain logic. Compute it on the server and return the ANSWER.** The browser gets a label, a count, a resolved cohort — never the maths.
- **The client computes presentation only**: formatting, sorting/filtering already-loaded rows, chart geometry.
- **The test**: if two implementations could disagree, and one of them decides *who gets contacted* or *what gets written*, it is domain logic. Ship one implementation, server-side.
- **"Fetch the data, then compute in the browser" is not an exception** — the round trip already happened, so ask the server the real question instead. Returning one label per row is also less traffic than returning every input row it was derived from.
- **Never widen a server package's audience to share domain logic with the client.** Add or extend a read-only Action that returns the answer (this is what the Action layer is for). If the browser genuinely must compute something, it goes in a package with no dependencies and no MJ peers, declared `shared` in `mj-app.json`.
- **Why this is a critical rule**: "which signal is dragging this record down" once existed in three places at once, two UI columns and a private copy inside a play. They silently diverged when the calculation was corrected to rank on the rubric weight. The play handed its label to an LLM as fact, so the stale copy would have asserted something false in a message to a real person.
- `.github/scripts/validate-client-package-boundary.sh` enforces the packaging half of this in CI. It cannot see a browser package that fetches rows and computes a rule on them, so that part is on you.

---

## Git & Branching

- **Before starting new work, check the current branch.** Feature branches are cut from `next` (integration), never from `main` (release). If you aren't already on an appropriately-named feature branch tracking `origin/<same-name>`, ask before creating one.
- **Feature branches MUST track a remote branch of the SAME name** — never `main`. `git checkout -b <name> && git push -u origin <name>`. Verify with `git branch -vv` before every push; a branch cut from `main` tracks `origin/main` by default, which is dangerous.
- **Flow**: feature → PR into `next` (`changes.yml` + `build.yml` + `distribution-gate.yml` validate) → merge. A release is two PRs, both opened by workflows: dispatch **Prepare a release** (`release-prep.yml`) to open `release/vX.Y.Z` → `main`, merge it with a merge commit, then `publish.yml` publishes to npm, tags, opens a `chore/backmerge-vX.Y.Z` → `next` PR, and merges it automatically (merge commit, App token) once its checks pass. If the checks fail or the merge is refused, the run goes red. If nothing was pushed to the branch (a flaky or timed-out check), re-run the failed checks, then re-run `publish.yml` on `main` and it merges; if anything was pushed to it (a conflict resolution or a fix), a human reviews it and merges the PR with a merge commit by hand. Either way the next release is blocked until it merges. Full runbook: [`docs/release.md`](docs/release.md).
- **No workflow or script may push to `main`/`next`** (`pnpm run lint:release-pushes` enforces it). Release automation pushes only `release/*` and `chore/backmerge-*` (via the release GitHub App) and the `vX.Y.Z` tag, and reaches `next` only by merging the back-merge PR through the API.
- **Never commit directly to `main`.** Hotfixes go through `next` and a normal **Prepare a release** release. An out-of-band hotfix PR straight to `main` is unsupported until it is designed: `publish.yml` would fail on its leftover changeset, or, with none, publish nothing. See [`docs/release.md`](docs/release.md#hotfixes).
- **Never hand-author the release bump or the back-merge** — `release-prep.yml` and `publish.yml` create them. Wanting to write one by hand means something upstream is wrong.
- **Release lines (`lts/X.Y`)**: Production releases come from release lines tracked in [`release-lines.json`](release-lines.json): `6.1` is frozen as LTS on `lts/6.1` (code-only patches released from `lts/6.1` under dist-tag `lts-6.1`), and `6.3` (`v7.x`, MJ `6.3.0-edge.4`) currently releases directly from `next` through `main` under dist-tag `latest`. Label bug-fix PRs into `next` with `backport lts/6.1` when they should reach the 6.1 LTS line. Full guide: [`guides/RELEASE_LINES.md`](guides/RELEASE_LINES.md).
- Repo: https://github.com/MemberJunction/bizapps-sonar

---

## Build & Environment

- **Build one package**: `pnpm run build` **in that package's directory**. Root builds run through Turborepo.
- **After any code change, build the affected package** and fix all TypeScript errors before moving on.
- **After bumping the MJ pins** (`@memberjunction/*`), run `node scripts/sync-app-version.mjs` and commit the `mj-app.json` change: `mjVersionRange` is derived from `packages/Entities`' MJ pin, and build-only's spec fails if the two drift.
- **Adding a dependency**: declare it in the individual package's `package.json`, then run `pnpm install` **at the repo root**. Never `pnpm install` inside a package. pnpm is strict: an import a package does not declare fails to resolve instead of falling through to a hoisted copy, so declare every import.
- **Config**: the repo-root `.env` holds everything (DB, auth, AI keys) for `mj migrate` and `mj codegen`. There is no in-repo API or Explorer; run the app on a host via `mj app install`, or link this workspace into an `mj dev workspace`.
- **UI dev loop**: a change under `packages/Angular` needs that package rebuilt *and* the Explorer dev server restarted. Seeds/CodeGen need the API restarted.
- Launch configs (MJAPI, MJExplorer, attach, Full Stack compound) are in `.vscode/launch.json`. Source maps are scoped to local packages only.

**Parallelize**: when you need to spin up tasks that are neither interactive nor interdependent, ALWAYS run them in parallel. **NEVER** process parallelizable work sequentially.

---

## Sonar Domain Conventions

- **Schema**: all Sonar tables live in **`__mj_BizAppsSonar`**. Migrations use `${flyway:defaultSchema}` as the placeholder.
- **Entity name prefix**: CodeGen names new entities `MJ_BizApps_Sonar: <Name>` (configured in `mj.config.cjs` `newEntityDefaults`).
- **Configuration is data**: models, factors, rubrics, windows, bands, write-back rules, and playbooks are all rows — code is the engine that interprets them. Don't hardcode scoring logic that belongs in configuration entities.
- **Data model groups** (plan §5): configuration (`ScoreModel`, `ScoreModelVersion`, `ModelRelatedEntity`, `ScoreBandSet`/`ScoreBand`) · factors & windows (`Factor`, `TimeWindow`, `ModelFactor`) · runtime output (`Score`, `ScoreFactorContribution`, `ScoreHistory`, `ScoreBandTransition`) · recompute/audit · Action governance & write-back · action layer · calibration network · templates.
- **Published model versions are immutable** — publishing snapshots full config into `ScoreModelVersion` for reproducible, auditable scores.
- **Factors satisfy one contract** (`IFactorEvaluator`): declarative (compiled to set-based SQL) or Action-backed (arbitrary code behind a promotion gate). The rubric engine never branches on which kind it holds.
- **`PercentOfTotal` is a trap.** The scorer writes it as 0 for a factor the member had no data on — exactly when that factor is hurting them most. Anything reasoning about *why* a score is low must rank on the configured `ModelFactor.Weight` instead, never on `PercentOfTotal`.

---

## CodeGen

Generated output lives in `packages/Entities/`, `packages/Actions/`, `packages/Server/src/generated/`, and `packages/Angular/src/lib/generated/`.

- **Never manually edit files in generated directories** — CodeGen overwrites them.
- **Always run CodeGen after schema changes**: `pnpm run mj:codegen` from the repo root.

---

## Database Migrations

Run `pnpm run mj:migrate` from the repo root. Migrations live in `/migrations` and target `__mj_BizAppsSonar` via `${flyway:defaultSchema}`.

- **Never include `__mj_CreatedAt`/`__mj_UpdatedAt` in CREATE TABLE** — CodeGen handles them.
- **Never create indexes for foreign key columns** — CodeGen creates them automatically.
- **Use hardcoded UUIDs for any row a migration inserts, never `NEWID()`.**
- **Never edit an APPLIED migration.** Changing it changes its Flyway checksum, which aborts every upgrade — and Flyway won't re-run an applied version, so the edit wouldn't land anyway. `V202607142340__…_Seed_App_Metadata.sql` (shipped in v0.2.0) and the released v0.3.x–v0.5.x hand-written metadata migrations are append-only history: editing the seed is what broke the v0.2.0 → v0.3.0 upgrade (PR #29).
- **Every migration needs a PostgreSQL twin** in `migrations-pg/V<same>__….pg.sql` (`check:pg-parity`; the release seed's twin comes from `mj:migrate:convert`). PG registers Sonar entities under different `__mj.Entity` IDs, so resolve entity FKs **by Name** there, not by hardcoded id.
- **Metadata is declarative JSON in PRs; never hand-write metadata SQL.** See "How Sonar's metadata ships" below.
- See [`migrations/README.md`](migrations/README.md).

---

## Code Style

- TypeScript strict mode, explicit typing.
- Always use MJ's generated `BaseEntity` subclasses for data work.
- Prefer union types over enums (better package exports). Prefer object shorthand.
- Naming: PascalCase for classes/interfaces **and public class members** (properties, methods, `@Input()`, `@Output()`); camelCase for private/protected members, locals, and parameters. Descriptive names, no abbreviations.
- Group imports by type (external, internal, relative).
- **NEVER use dynamic `require()`/`import()`** — static imports at the top of the file, unless explicitly requested.
- Errors: try/catch with meaningful messages.

### Functional decomposition is mandatory
- **NEVER** write long monolithic functions that do several things.
- **MAXIMUM** ~30-40 lines per function (excluding comments).
- If a function is getting long, STOP and refactor it immediately.

---

## MemberJunction Data Access & Performance Standard

### Core Data Access Rules
- **Never instantiate `BaseEntity` subclasses directly.** Use `const md = new Metadata(); await md.GetEntityObject<T>('MJ_BizApps_Sonar: Score Models', contextUser)`.
- **Server-side, ALWAYS pass `contextUser`** to `GetEntityObject` and `RunView`.
- **Never spread a `BaseEntity`** — `{ ...entity }` silently loses everything. Use `{ ...entity.GetAll() }`.
- **`RunView` does NOT throw.** Check `result.Success` and read `result.ErrorMessage`; `result.Results` may be undefined.
- **`ResultType`**: `entity_object` when you need to mutate and save; `simple` + `Fields` when you only read. `Fields` is ignored with `entity_object`.
- **Use `RunViews` (plural) for multiple independent queries** — one batch, not N calls.
- **NEVER call `RunView` inside a loop.** Load once (chunk large `IN (...)` lists), then process in memory.
- **Prefer denormalized view fields** over a second lookup query; most MJ views already include them.

### 5-Rule BizApps Performance & Caching Standard
Every package in Sonar (both browser `@mj-biz-apps/sonar-ng` and server `sonar-engine`/`sonar-actions`/`sonar-core-entities-server`) MUST follow these five rules:

1. **`BaseEngine` (`SonarEngineBase`) for bounded taxonomy & configuration metadata:**
   - Read bounded configuration entities (`Score Models`, `Score Band Sets`, `Score Bands`, `Time Windows`, `Model Related Entities`, `Factors`, `Model Factors`) via `await SonarEngineBase.Instance.Config(false, contextUser, provider)` and its O(1) lookup helpers (`GetModelById`, `GetBandsForBandSet`, `GetBandMapForBandIds`, `GetModelFactorsForModel`, `GetFactorById`, `GetTimeWindowById`, `GetRelatedEntitiesForModel`, `GetSignalCountsByModel`) or `ObserveProperty` streams (`ScoreModels$`, `ScoreBands$`, etc.).
   - **NEVER** bulk-cache unbounded runtime/audit/snapshot tables (`Scores`, `Score Factor Contributions`, `Score Histories`, `Score Band Transitions`, `Score Recompute Runs`, `Score Model Audit Events`, `Score Model Versions`) in `SonarEngineBase`.
   - `SonarEngineBase` lives in `@mj-biz-apps/sonar-entities` (`shared` tier) so both browser and server import it without violating `.github/scripts/validate-client-package-boundary.sh`.

2. **Multi-provider / impersonation / RLS `CacheLocal` safety:**
   - Engines track the active provider passed to `Config()` (`ProviderToUse` returns `this._activeProvider ?? super.ProviderToUse`), pass `provider` unchanged to `super.Load(...)` (never hardcode `Metadata.Provider`), and force-refresh on provider switches or client user switches.
   - Set `CacheLocal: true` ONLY on global non-RLS bounded config tables; ALWAYS set `CacheLocal: false` on any RLS-protected or user-scoped entity (dynamically checked via entity `Permissions` / `GetUserRowLevelSecurityInfo`).
   - Gate optional/permissioned entities with entity-existence + `GetUserPermisions(user)?.CanRead` checks so restricted roles degrade cleanly.

3. **`rv.RunViews([...])` batching + `ResultType: 'simple'` + `Fields`:**
   - Collapse `Promise.all([new RunView().RunView(...), ...])` and sequential independent `await rv.RunView(...)` calls into ONE `rv.RunViews([...])` batch (using `RunView.FromMetadataProvider(this.ProviderToUse)` whenever a provider is in scope).
   - Always pass `ResultType: 'simple'` and an explicit `Fields` allowlist on read-only queries (skip `BaseEntity` hydration and large JSON blobs like `ConfigSnapshotJSON` unless needed).

4. **Bounded per-container cache vs. NEVER caching arbitrary filtered lists:**
   - When a view needs repeated reads of a single container (e.g., `ConversationEngine`-style per-container cache), key it by `(containerId, viewerUserId)`, cap its size, and invalidate on `BaseEntity` save/delete events + user/provider switches.
   - **NEVER** build ad-hoc in-memory caches over arbitrary filtered/paginated queries (like triage searches or score pages).

5. **RLS-safe two-step entity reads (zero raw SQL subqueries):**
   - To fetch child rows scoped to parent rows (e.g., `Score Factor Contributions` for a model's `Scores`), execute a first-class `RunView` on the scoping/parent entity first, then batch chunked `ParentID IN (...)` reads via `rv.RunViews([...])`.
   - **NEVER** embed raw SQL subqueries (`WHERE ScoreID IN (SELECT ID FROM [schema].[BaseTable] ...)`) inside `RunView.ExtraFilter` — subqueries bypass MJ entity permissions and Row-Level Security on the subqueried table.

---

## Angular Practices

- Inject `ChangeDetectorRef` and call `cdr.detectChanges()` after programmatic changes. Prefer `Promise.resolve().then()` over `setTimeout` for microtask timing.
- Use getter/setter `@Input()`s when a change needs to trigger work, so the trigger is explicit.
- **ALWAYS** use `<mj-loading>` from `@memberjunction/ng-shared-generic`. **NEVER** hand-roll a spinner.
- **Confirm/Submit buttons go LEFT**, Cancel RIGHT.
- Icons: Font Awesome (already included).

### L0→L4 UI Layering & Desktop/Electron Compatibility
- **Respect the L0→L4 layering boundary**: keep L0–L2 shared primitives and widgets (`lib/widgets/`, `lib/custom/shared/`) free of `@angular/router` and Explorer shell coupling, and keep L3–L4 Explorer surfaces (`BaseResourceComponent`) thin over server-computed data (`mj-app.json` client/shared boundary).
- **Zero `localStorage`/`sessionStorage` for user preferences**: Desktop/Electron workspaces and multi-device Web sessions share or swap origins independently of browser storage. Persist all user/UI preferences via `UserInfoEngine.Instance` (`GetSetting`, `SetSettingDebounced`, `SetSetting` backed by `MJ: User Settings`) so preferences stay isolated per workspace/user and sync cleanly across Web and Desktop.
- **Host-agnostic transport & URLs**: never hardcode `window.location` origins or root-relative `/api` paths; always go through MJ's `GraphQLDataProvider`, `RunView`/`RunViews`, and `GraphQLActionClient`.

---

## Purpose

See [`/plans/plan.md`](plans/plan.md) for the complete design and roadmap.

## Showcase & Screenshot Refresh Skill

- **Public Showcase Walkthrough**: [`docs/SHOWCASE_GUIDE.md`](docs/SHOWCASE_GUIDE.md) — International Cheese Federation (ICF) functional, AI, and security showcase.
- **Screenshot Refresh Skill**: [`.claude/skills/refresh-readme-screenshots/SKILL.md`](.claude/skills/refresh-readme-screenshots/SKILL.md) (mirrored at [`.agents/skills/refresh-readme-screenshots/SKILL.md`](.agents/skills/refresh-readme-screenshots/SKILL.md)) and [`docs/README_SCREENSHOTS_PLAYBOOK.md`](docs/README_SCREENSHOTS_PLAYBOOK.md).
- **Commands**: `pnpm run seed:showcase`, `pnpm run test:integration:live`, and `pnpm run screenshots:refresh`.

## How Sonar's metadata ships

Sonar uses **MJ's release-time metadata model**, the same as MJ core and the other Open Apps ([Release Metadata Migrations Guide](https://github.com/MemberJunction/MJ/blob/next/guides/RELEASE_METADATA_MIGRATIONS_GUIDE.md); the gates mirror bizapps-common / bizapps-forms). `mj app install` runs migrations only, so metadata reaches a host only through a migration — but that migration is generated at release, not written in your PR.

- **A PR that changes metadata carries the JSON under `metadata/` only**: fields, `@lookup`/`@file`/`@parent`, a `primaryKey` UUID from `uuidgen`, no `sync` block. **No `*Metadata_Sync.sql`, and no hand-written forward migration that inserts or updates metadata rows** (Actions, Agents, Prompts, Queries, Applications, Entity settings, bands, windows, …). A metadata-only PR with no migration is correct, and its gates are green. Reviewers (human or AI) must not flag the missing SQL.
- **The build engineer generates ONE consolidated `V<ts>__v<x.y>.x__Metadata_Sync.sql` per release** (+ its PG twin via `mj:migrate:convert`) by running `mj sync push` against a clean database built from the shipped chain. Recipe: [`migrations/README.md`](migrations/README.md) → "Regenerating the metadata seed".
- **Gates**: `pnpm run lint:distribution` (every PR — placeholders only, both dialects + teardown). `pnpm run check:release-seed` and `pnpm run check:seed-cadence` are **release** gates run by `release-prep.yml` (via `pnpm run release:plan`) and again by `publish.yml`; they fail between releases by design, and a release whose metadata is ahead of its seed fails there.
- The old per-PR content-hash manifest (`migrations/metadata-seed.manifest.json`, `pnpm run seed:manifest`) and the `changes.yml` metadata↔migration tripwire are **retired**. Don't bring them back.
- If a non-metadata migration must write a row `metadata/` also declares, update the JSON in the same PR — otherwise the next release seed silently reverts it.
