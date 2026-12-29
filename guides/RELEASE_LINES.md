# Release lines

bizapps-sonar follows MJ's branch model, as agreed in the "OpenApp Release Lines" spec (Nov 10,
2026). By default, `next` is built on MJ Edge and never publishes; each MJ version gets a release
line, `lts/<MJ major.minor>`, which is what production hosts run. As a documented exception, the
newest line may release directly from `next` through `main` when `release-lines.json` sets
`branch: "next"` and `releasesThrough: "main"` (see [Publishing directly from `next` and the
direct-cut path](#publishing-directly-from-next-and-the-direct-cut-path)).

| Branch | Built on | Publishes | What lands there |
|---|---|---|---|
| `next` | MJ Edge | never (except when listed as the `main` line's `branch` in `release-lines.json`) | all new work, first |
| `lts/X.Y` | MJ X.Y | yes | backports from `next` |
| `main` | the newest line | yes, as `latest` | release merges only |

## The line status record

[`release-lines.json`](../release-lines.json) lists each line: its branch, the MJ version it was
cut for (`mjVersion`, never raised), the app major it publishes, whether it is `open` or `lts`,
and whether it releases through `main` or from its own branch. It also lists `next`'s edge-only
migrations. CI always reads the copy on `next`. Freezing a line or marking a migration edge-only is a
support decision: have one of the owners in `.github/CODEOWNERS` review the change (Sonar's
`protect-release-branches` ruleset does not enforce CODEOWNERS automatically).

A line is `open` (features, fixes and migrations, all backported from `next`) or `lts` (code
fixes only). An LTS line never reopens.

## Daily flow

1. Open the PR against `next`, with a changeset as today.
2. Add a `backport lts/X.Y` label for each line it should reach. When the PR merges, the bot opens
   one cherry-pick PR per line. A conflict comes back as a draft PR for you to finish; if you add
   a commit of your own to resolve it, add the `backport-adjusted` label.
3. A PR that **adds a migration** must be labelled for **every open line**, or be edge-only (it
   needs the upcoming MJ version): list each of its files in `next.edgeOnlyMigrations`. Edge-only
   migrations stay on `next` until the next cut. Don't mix edge-only and shared migrations in one
   PR.
4. Shared migrations must run on the oldest open line's MJ version. Generate them (CodeGen) in a
   workspace checked out on that line, then land the result on `next`.

## Publishing

- **Newest line, through `main`:** Sonar cuts releases via **Prepare a release**
  ([`.github/workflows/release-prep.yml`](../.github/workflows/release-prep.yml); see
  [`docs/release.md`](../docs/release.md)). It runs the release gates (`lint:distribution`,
  `check:release-seed`, `check:seed-cadence`, `check:pg-parity`), bumps versions on `release/vX.Y.Z`,
  and opens a PR into `main` for human review. When that PR merges into `main`,
  [`.github/workflows/publish.yml`](../.github/workflows/publish.yml) re-runs all release gates and
  tests, publishes to npm under `latest`, tags `vX.Y.Z`, and opens a `chore/backmerge-vX.Y.Z` PR
  back into `next` (merging it only after its CI checks pass).
- **Older line, from its own branch (`lts/X.Y`):** code-only patches backported to `lts/X.Y` are
  released under dist-tag `lts-X.Y`. (Dedicated `lts/*` publish automation will be wired in when
  the first `lts/*` patch is needed; until then, `publish.yml` only publishes from `main`.)

## The checks

| Check | On | What it enforces |
|---|---|---|
| `lines: record` | PRs into `next` | `release-lines.json` is valid; a line's branch, MJ version and major never change; LTS never reopens |
| `lines: backport or edge-only` | PRs into `next` | an added migration is labelled for every open line, or is edge-only; no migration goes to an LTS line |
| `lines: on next first` | PRs into `lts/*` | every commit carries `(cherry picked from commit <sha>)` with `<sha>` on `next`; hand-written conflict fixes need `backport-adjusted` |
| `lines: migrations` | PRs into `lts/*` | open line: its migrations are `next`'s, same content, no edge-only ones, none deleted, none added older than the line's newest per folder (`migrations/` and `migrations-pg/`); LTS line: no migration or metadata change, no minor or major changeset |
| `lines: mj pin` | PRs into `lts/*` and `main` | `@memberjunction/*` peers are the line range (`>=6.2.1 <6.3.0`), pins and the lockfile stay on the line's MJ minor, and `mj-app.json` has the line range and `"line"` |
| `repo: guards` | all PRs | cross-app ranges have an upper bound (private packages too); `mj.config.cjs` never sets `outOfOrder: true` |

The `next` timestamp watermark compares against `next`'s newest, which a backport is often older
than, so it does not run on a line. `lines: migrations` keeps the line's own per-folder watermark
(`migrations/` and `migrations-pg/` independently, so a late PostgreSQL counterpart can land after
its SQL Server file) and forbids deleting migrations already on the line: a backport may not add a
migration older than or equal to the line's newest in that folder. A line may skip `next`'s
migrations; it does not have to follow `next`'s order.

This watermark depends on `protect-lts` requiring branches to be up to date before merging
(`strict_required_status_checks_policy: true`) or a merge queue, so `lines: migrations` re-runs
whenever the line moves and two concurrent backports cannot merge out of order on a stale green
check.

## Publishing directly from `next` and the direct-cut path

Normally `next` is an integration-only branch and never versions or publishes. When a new MJ minor
(such as MJ `6.3` / app major `v7.0.0`) is the active development target and no separate `lts/6.3`
branch has been cut yet, `release-lines.json` allows a **single documented exception**:

- The newest line (and only the line with `releasesThrough: "main"`) may set `"branch": "next"`.
- While on `next`, dispatching **Prepare a release** (`release-prep.yml`) runs the release gates
  and opens `release/vX.Y.Z -> main` for human review. Merging that PR triggers `publish.yml`,
  which re-runs the release gates and unit tests, publishes under `latest`, tags `vX.Y.Z`, and
  opens `chore/backmerge-vX.Y.Z -> next` (merging it after checks pass).
- **Published peers stay capped to the line's MJ minor** (`>=6.3.0-edge.4 <6.4.0`, never `^6.3.0-edge.4`),
  enforced by `check-mj-line.mjs` so hosts on MJ `6.4` can never accidentally install a `6.3`-line
  release.
- While `branch === "next"`, `lines: record` allows `mjVersion` to graduate **strictly forward**
  within the same `major.minor` (for example `6.3.0-edge.4` → `6.3.0-edge.5` → `6.3.0`). Downgrades
  and cross-minor moves are rejected, and `mjVersion` locks permanently once cut to `lts/X.Y`.

### Guaranteed direct-cut path (`next` → `lts/6.3`)

When the next MJ minor arrives (e.g. MJ `6.4`), graduating `6.3` off `next` is a single clean
direct cut with **zero migration re-stamping**, because `lts/6.3` is cut straight from `next`'s HEAD
where every `6.3` migration already lives in order:

1. Cut the LTS branch directly from `next`:
   ```bash
   git branch lts/6.3 origin/next
   git push origin lts/6.3
   ```
   (Protect `lts/*` with branch-protection rulesets when configured for the repo.)
2. On `next`, update `release-lines.json` in one PR:
   - Flip `lines["6.3"]` from `"branch": "next"`, `"releasesThrough": "main"`, `"status": "open"` to
     `"branch": "lts/6.3"`, `"releasesThrough": "branch"`, `"status": "lts"` (and optionally graduate
     `mjVersion` forward to GA `"6.3.0"` in the same PR or beforehand).
   - Add `lines["6.4"]` with `"branch": "next"`, `"releasesThrough": "main"`, `"status": "open"`,
     `"mjVersion": "6.4.0-edge.1"`, `"appMajor": 8`.
3. `ValidateTransition` explicitly allows this one-way `"next"` → `"lts/6.3"` graduation (while
   forbidding any reversal back to `"next"`, any `mjVersion` change after the cut, or reopening an
   `lts` line).

## Cutting a line

The line cut is coordinated across apps: bizapps-common first, then the apps that depend on it.

1. On `next`, add the line to `release-lines.json` (`status: open`, `releasesThrough: main`) and
   move the previous newest line to `releasesThrough: branch`. Merge after a review by one of its owners.
2. Create `lts/X.Y` from `next` and verify it is covered by the `protect-lts` ruleset (`lts/*`),
   with "Require branches to be up to date before merging" (`strict_required_status_checks_policy: true`)
   enabled.
3. On a branch off the new line, run
   `node .github/scripts/check-mj-line.mjs --line X.Y --file release-lines.json --fix`, then
   `pnpm install --lockfile-only`. This caps the MJ peers at the line, pins `mj-app.json`, and
   adds `"line"`. Set the line's `.github/CODEOWNERS` to `* <the line's reviewers>`; protect-lts
   requires code-owner review, so every change to the line needs one of them. From the 6.3 line on,
   also add a `major` changeset (each line has its own app major) that includes the host upgrade
   instructions from [Moving to a new line](#moving-to-a-new-line).
   Open it into `lts/X.Y` with the `line-cut` label (a maintainer or admin adds it).
4. The first release of a new newest line has to replace `main`'s history with the line's. That
   step is not automated yet; it is written up when the 6.3 line is cut.

## Moving to a new line

A line takes `next`'s migrations with `next`'s timestamps, but may skip some (both edge-only
migrations and shared migrations skipped before a newer backport). Because `mj migrate` keeps
`outOfOrder` off by default (`repo: guards` forbids committing `outOfOrder: true` in
`mj.config.cjs`), a host moving from an older line to a new line cut from `next` has already
applied newer timestamps than the migrations it skipped, so a normal `mj migrate` run refuses them
as out of order.

When upgrading hosts to a new line:

1. **One-time out-of-order upgrade run (host step):** `mj app upgrade` builds its Skyway config
   without `outOfOrder` (Open App schemas leave `outOfOrder` off), so hosts apply the skipped
   migrations with `mj migrate` before running `mj app upgrade`:
   1. Place the new release's `migrations/` directory on disk.
   2. Temporarily add `outOfOrder: true` to `mj.config.cjs` (do not commit it).
   3. Run `mj migrate --schema <app schema> --dir <the new release's migrations/>` so Skyway applies
      the skipped migrations out of order and leaves `validate` clean.
   4. Remove `outOfOrder: true` from `mj.config.cjs` for normal operation.
   5. Run `mj app upgrade` as normal to complete the upgrade.
   Because the new line keeps `next`'s original migration files and timestamps intact, this works
   without mutating `next` databases and handles multiple older lines that skipped different
   migrations.
2. **Release notes (how hosts are told):** Include this one-time `outOfOrder` upgrade step in the
   new line's `major` changeset (cutting a line step 3) so it ships in the major release notes and
   CHANGELOG for every host upgrading from an older line. Use this template text in the `major`
   changeset (replacing `<app schema>` with this app's schema):

   ````markdown
   ### Upgrading from an older release line

   If you are upgrading from an older release line that skipped earlier migrations, run a one-time
   out-of-order migration before `mj app upgrade`:

   1. Have the new release's `migrations/` directory on disk.
   2. Temporarily set `outOfOrder: true` in `mj.config.cjs` (do not commit this change).
   3. Run:
      ```bash
      mj migrate --schema <app schema> --dir <the new release's migrations/>
      ```
   4. Remove `outOfOrder: true` from `mj.config.cjs`.
   5. Run `mj app upgrade` to finish upgrading the app.
   ````

3. **Cut-time verification:** Before publishing the new line's first release, test upgrading a
   database built from each supported older line's migrations to the new line with `outOfOrder`
   enabled, and compare the resulting database schema against a fresh database built from `next`'s
   migrations. Do not check only that the upgrade succeeds without SQL errors: a skipped
   migration's CodeGen tail applied late can recreate an older view or procedure over a newer one
   silently. If the upgraded schema differs from the fresh `next` database or the upgrade fails,
   land a corrective migration on `next` and backport it to the new line before publishing.

## Not settled yet

- Whether a migration generated by a newer MJ's CodeGen runs on an older MJ database. Until it is
  verified, generate shared migrations on the oldest open line (daily flow step 4).
- How long an LTS line is supported, and who retires it.
