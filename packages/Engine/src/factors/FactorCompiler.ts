import { LogStatus, Metadata, UserInfo, EntityInfo, EntityFieldInfo } from "@memberjunction/core";
import {
    mjBizAppsSonarFactorEntity,
    mjBizAppsSonarModelRelatedEntityEntity,
    mjBizAppsSonarTimeWindowEntity,
    SonarEngineBase,
} from "@mj-biz-apps/sonar-entities";
import { IFactorEvaluator } from "../contracts/IFactorEvaluator";
import { CompiledFactorEvaluator } from "./CompiledFactorEvaluator";
import { ActionFactorEvaluator, ActionFactorSpec, ActionRunner, DEFAULT_MAX_CONCURRENCY, parseActionParams } from "./ActionFactorEvaluator";
import { AnchorKeyColumn, CompiledFactorSpec, CompiledJoin, CompiledWindow, buildAggregateExpression, windowNeedsAnchorJoin } from "./factorSql";
import {
    CompiledFilter,
    CompositeFilterDescriptor,
    compileFilter,
} from "./filter";
import { RunViewFactorEvaluator, RunViewFactorSpec } from "./RunViewFactorEvaluator";
import { isBusinessEntity } from "../metadata/entityScope";
import {
    SupportedAggregation,
    runViewIneligibilityReason,
    toPopulationWindow,
} from "./runViewFactor";

/**
 * Which read path a declarative factor evaluates through.
 *
 * - `compiled` (default) — one set-based SELECT via `provider.ExecuteSQL`. Fastest; applies neither
 *   entity permissions nor Row-Level Security.
 * - `runview` — `RunView` + in-memory folding, so permissions and RLS DO apply. Moves the measure
 *   rows into the app tier instead of collapsing them in the database.
 *
 * Both satisfy `IFactorEvaluator`, so nothing downstream branches on the choice. It is a setting
 * rather than a migration because the point is to measure the two against realistic data volume
 * before committing to one.
 */
export type FactorReadPath = "compiled" | "runview";

/**
 * Factory. Turns a factor's stored configuration into a ready-to-run evaluator (config in →
 * IFactorEvaluator out). This is the only place that decides which kind of evaluator to
 * build; everything downstream stays blind to the choice.
 *
 * Scope: Declarative + Action-backed factors; Count/Sum/Avg/Min/Max/DistinctCount/Exists/Recency
 * aggregations; single- AND multi-hop related entities (explicit RelationshipPath or auto-resolved
 * by reverse-FK BFS), including **composite (multi-column) foreign keys** at every hop and a
 * composite anchor key; Rolling/Calendar/SinceEvent/RenewalRelative windows (or none). Anything
 * outside that throws a clear error rather than silently emitting wrong SQL — we widen deliberately.
 */
/** One hop of a `ModelRelatedEntity.RelationshipPath`: the FK column(s) to follow toward the anchor.
 *  A single-column FK names one; a COMPOSITE FK names all its columns. `entity` (the join target's
 *  name) is optional/informational — the target + its full column bundle are derived from FK metadata. */
export interface RelationshipHop {
    fks: string[];
    entity?: string;
}

/**
 * Parse `ModelRelatedEntity.RelationshipPath` into ordered hops (leaf → anchor). Empty / "[]" /
 * null → no path (single-hop). Anything else must be a JSON array of `{ fk }` objects; malformed
 * config throws rather than silently degrading to single-hop. Pure + unit-testable.
 */
export function parseRelationshipPath(raw: string | null): RelationshipHop[] {
    if (!raw || raw.trim() === "" || raw.trim() === "[]") {
        return [];
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error("FactorCompiler: RelationshipPath is not valid JSON.");
    }
    if (!Array.isArray(parsed)) {
        throw new Error(
            "FactorCompiler: RelationshipPath must be a JSON array of hops, e.g. [{ \"fk\": \"EmailSendID\" }].",
        );
    }
    return parsed.map((hop, i) => {
        if (typeof hop !== "object" || hop === null) {
            throw new Error(`FactorCompiler: RelationshipPath hop ${i} must be an object.`);
        }
        const rec = hop as Record<string, unknown>;
        // Accept single-column `fk: "X"` (back-compat) OR composite `fks: ["A","B"]`. The compiler
        // re-derives the full bundle from FK metadata, so only one column per hop is strictly needed
        // to identify the target — but a composite FK may name all of them.
        const fks = Array.isArray(rec.fks)
            ? rec.fks.filter((v): v is string => typeof v === "string" && v.length > 0)
            : typeof rec.fk === "string" && rec.fk.length > 0
              ? [rec.fk]
              : [];
        if (fks.length === 0) {
            throw new Error(
                `FactorCompiler: RelationshipPath hop ${i} needs a non-empty string 'fk' (or 'fks' array).`,
            );
        }
        return {
            fks,
            entity: typeof rec.entity === "string" ? rec.entity : undefined,
        };
    });
}

/** Minimal entity shape the auto path-finder needs (EntityInfo satisfies it structurally). */
export interface FkGraphEntity {
    ID: string;
    Name: string;
    Fields: { Name: string; RelatedEntityID: string | null }[];
}

/** Max hops the auto-resolver searches before giving up (bounds pathological graphs). */
const MAX_AUTO_PATH_DEPTH = 5;

/**
 * Auto-resolve the FK path from a leaf entity back to the anchor by BFS *outward from the anchor*
 * over reverse-FK (parent→child, one-to-many) edges — "what data hangs off the anchor." Returns
 * the leaf→anchor hops the join-walker consumes (the final anchor-adjacent→anchor FK is left for
 * resolveAnchorKeyColumn). Because every edge followed is a single child→parent FK on the return
 * trip, each leaf row maps to exactly one anchor → no fan-out, no DISTINCT needed. Guards:
 *   - unreachable (no descendant FK chain within maxDepth) → throw, suggest explicit RelationshipPath;
 *   - ambiguous (≥2 shortest paths) → throw, require explicit RelationshipPath.
 * Pure over the entity list (no metadata I/O), so directly unit-testable.
 */
export function findAutoPathHops(
    entities: FkGraphEntity[],
    anchorEntityID: string,
    leafEntityID: string,
    maxDepth: number = MAX_AUTO_PATH_DEPTH,
): RelationshipHop[] {
    // Reverse-FK adjacency: parentID → [{ childID, fks }]. An FK on child C pointing to parent P is
    // the outward edge P → C (traversing it is one-to-many; the return C → P is many-to-one). A
    // COMPOSITE FK is several fields on C all pointing at P — we group them into ONE bundled edge so
    // it's a single arrow (not parallel arrows that read as a false fork / ambiguity).
    const childrenOf = new Map<string, { childID: string; fks: string[] }[]>();
    for (const e of entities) {
        const fksByParent = new Map<string, string[]>();
        for (const f of e.Fields) {
            if (!f.RelatedEntityID) continue;
            const list = fksByParent.get(f.RelatedEntityID) ?? [];
            list.push(f.Name);
            fksByParent.set(f.RelatedEntityID, list);
        }
        for (const [parentID, fks] of fksByParent) {
            const list = childrenOf.get(parentID) ?? [];
            list.push({ childID: e.ID, fks });
            childrenOf.set(parentID, list);
        }
    }

    // Level-order BFS from the anchor; track distance, count of shortest paths (for ambiguity),
    // and one predecessor edge (valid to follow because the path is unique when pathCount === 1).
    const dist = new Map<string, number>([[anchorEntityID, 0]]);
    const pathCount = new Map<string, number>([[anchorEntityID, 1]]);
    const pred = new Map<string, { fromID: string; fks: string[] }>();
    const queue: string[] = [anchorEntityID];
    while (queue.length) {
        const cur = queue.shift() as string;
        const d = dist.get(cur) as number;
        if (d >= maxDepth) continue;
        for (const edge of childrenOf.get(cur) ?? []) {
            if (!dist.has(edge.childID)) {
                dist.set(edge.childID, d + 1);
                pathCount.set(edge.childID, pathCount.get(cur) as number);
                pred.set(edge.childID, { fromID: cur, fks: edge.fks });
                queue.push(edge.childID);
            } else if (dist.get(edge.childID) === d + 1) {
                // Another equally-short route into this node → accumulate (ambiguity signal).
                pathCount.set(
                    edge.childID,
                    (pathCount.get(edge.childID) as number) + (pathCount.get(cur) as number),
                );
            }
        }
    }

    const nameOf = (id: string) => entities.find((e) => e.ID === id)?.Name ?? id;
    if (!dist.has(leafEntityID)) {
        throw new Error(
            `FactorCompiler: no foreign-key path from the anchor to '${nameOf(leafEntityID)}' within ${maxDepth} hops — add a relationship or set an explicit RelationshipPath.`,
        );
    }
    if ((pathCount.get(leafEntityID) ?? 0) > 1) {
        throw new Error(
            `FactorCompiler: multiple foreign-key paths from the anchor to '${nameOf(leafEntityID)}' — set an explicit RelationshipPath to disambiguate.`,
        );
    }

    // Walk predecessors leaf → anchor, building the anchor→leaf FK list. The walker wants the
    // leaf-side hops only (it resolves the anchor-adjacent→anchor FK itself), so drop that first
    // FK and reverse into leaf→anchor order.
    const anchorToLeafFks: string[][] = [];
    let node = leafEntityID;
    while (node !== anchorEntityID) {
        const step = pred.get(node) as { fromID: string; fks: string[] };
        anchorToLeafFks.unshift(step.fks);
        node = step.fromID;
    }
    return anchorToLeafFks
        .slice(1)
        .reverse()
        .map((fks) => ({ fks }));
}

export class FactorCompiler {
    /** The runner that executes Action-backed factors (injected so this module needn't import the
     *  heavy MJ Actions engine — the orchestrator supplies the real one). Absent → Action factors
     *  can't compile. */
    constructor(
        private readonly actionRunner?: ActionRunner,
        /** Preferred read path for declarative factors. Ineligible factors fall back to `compiled`. */
        private readonly readPath: FactorReadPath = "compiled",
    ) {}

    public async compile(
        factor: mjBizAppsSonarFactorEntity,
        contextUser: UserInfo,
    ): Promise<IFactorEvaluator> {
        this.assertSupported(factor);

        // Action-backed factors run arbitrary code (an MJ Action), not SQL — a separate evaluator.
        if (factor.FactorType === "ActionBacked") {
            return this.compileActionFactor(factor);
        }

        const { leafEntity, relationshipPath } = await this.resolveSource(
            factor,
            contextUser,
        );
        // SECURITY GATE: the compiled read path runs raw SQL on the service connection
        // (provider.ExecuteSQL), which applies NEITHER entity permissions NOR Row-Level Security —
        // so every table the query can touch (anchor, each join hop, the leaf) must pass the
        // business-entity scope AND the calling user's Read permission BEFORE any SQL is built.
        const anchorEntity = new Metadata().EntityByID(factor.AnchorEntityID);
        if (!anchorEntity) {
            throw new Error(`FactorCompiler: anchor entity ${factor.AnchorEntityID} not found in metadata.`);
        }
        this.assertEntityReadable(anchorEntity, "anchor entity", contextUser);
        this.assertEntityReadable(leafEntity, "data source", contextUser);
        // Resolve the path from the leaf (measure) entity to the anchor: single-hop (leaf has a
        // direct FK to the anchor) or multi-hop (follow RelationshipPath, emitting JOINs).
        const { joins, anchorKeyColumns } = this.resolveJoinPath(
            leafEntity,
            relationshipPath,
            factor.AnchorEntityID,
            contextUser,
        );
        const validColumns = leafEntity.Fields.map((f) => f.Name);
        // The leaf table's handle — every leaf column (aggregate/window/filter) is qualified with it
        // so a multi-hop join never hits an ambiguous-column error on a shared column name.
        const leafTable = `[${leafEntity.SchemaName}].[${leafEntity.BaseTable}]`;
        const window = await this.resolveWindow(factor, validColumns, contextUser);
        const filter = this.resolveFilter(factor, validColumns, leafTable);
        const anchorJoin = windowNeedsAnchorJoin(window)
            ? this.resolveAnchorTable(factor.AnchorEntityID)
            : { table: null, pkColumn: null };
        // Per-anchor windows read a boundary date off the anchor row via a single-column anchor join;
        // a composite anchor would need a multi-column anchor join too. Not wired yet — fail loud
        // rather than emit a query that joins on only the first key column.
        if (windowNeedsAnchorJoin(window) && anchorKeyColumns.length > 1) {
            throw new Error(
                `FactorCompiler: per-anchor windows (SinceEvent/RenewalRelative) are not supported for ` +
                    `composite-key anchors yet (factor ${factor.ID}).`,
            );
        }

        const spec: CompiledFactorSpec = {
            factorId: factor.ID,
            relatedTable: leafTable,
            anchorKeyColumns,
            joins,
            window,
            anchorTable: anchorJoin.table,
            anchorPkColumn: anchorJoin.pkColumn,
            // The aggregate expression validates AggregateFieldName against the related
            // entity's real columns, so it is built here (after the entity is resolved).
            aggregateSql: buildAggregateExpression(
                factor.Aggregation,
                factor.AggregateFieldName,
                validColumns,
                leafTable,
            ),
            filterClause: filter.clause,
            filterParams: filter.params,
        };
        // Both evaluators satisfy IFactorEvaluator, so this is the only place the choice is made.
        // Ineligible factors fall back rather than fail — and say why, because a silent fallback
        // would make a measurement of the two paths meaningless.
        if (this.readPath === "runview") {
            const ineligible = runViewIneligibilityReason({
                aggregation: factor.Aggregation,
                joinCount: joins.length,
                anchorKeyColumnCount: anchorKeyColumns.length,
                windowKind: window?.kind ?? null,
                hasFilterExpression: !!factor.FilterExpression,
            });
            if (!ineligible) {
                return new RunViewFactorEvaluator(
                    this.buildRunViewSpec(factor, leafEntity, anchorKeyColumns, window),
                );
            }
            LogStatus(
                `FactorCompiler: factor '${factor.Name}' (${factor.ID}) falls back to the compiled ` +
                    `read path — ${ineligible}.`,
            );
        }
        return new CompiledFactorEvaluator(spec);
    }

    /**
     * Re-express an already-resolved declarative factor in entity/field terms for the RunView path.
     *
     * Only called after {@link runViewIneligibilityReason} returns null, which is what makes the single-FK and
     * window-kind assumptions here safe.
     */
    private buildRunViewSpec(
        factor: mjBizAppsSonarFactorEntity,
        leafEntity: EntityInfo,
        anchorKeyColumns: AnchorKeyColumn[],
        window: CompiledWindow | null,
    ): RunViewFactorSpec {
        return {
            factorId: factor.ID,
            factorName: factor.Name,
            sourceEntityName: leafEntity.Name,
            // Eligibility guarantees exactly one. The compiled path's `fkColumn` is an EntityField
            // name (validColumns comes from leafEntity.Fields), so it is already RunView vocabulary.
            anchorFkFields: [anchorKeyColumns[0].fkColumn],
            aggregation: factor.Aggregation as SupportedAggregation,
            aggregateFieldName: factor.AggregateFieldName,
            window: toPopulationWindow(window),
            // Eligibility excludes factors with a FilterExpression, so there is nothing to carry.
            extraFilter: null,
        };
    }

    /** The anchor entity's table (bracket-quoted) + PK column, for per-anchor window joins. */
    private resolveAnchorTable(anchorEntityID: string): { table: string; pkColumn: string } {
        const anchor = new Metadata().EntityByID(anchorEntityID);
        if (!anchor) {
            throw new Error(`FactorCompiler: anchor entity ${anchorEntityID} not found in metadata.`);
        }
        const pk = anchor.PrimaryKeys[0]?.Name;
        if (!pk) {
            throw new Error(`FactorCompiler: anchor entity '${anchor.Name}' has no primary key.`);
        }
        return { table: `[${anchor.SchemaName}].[${anchor.BaseTable}]`, pkColumn: pk };
    }

    /**
     * Parse the factor's FilterExpression (Kendo filter JSON) into a parameterized WHERE
     * fragment. No FilterExpression → no clause. Fields are validated against the related
     * entity's columns inside compileFilter.
     */
    private resolveFilter(
        factor: mjBizAppsSonarFactorEntity,
        validColumns: string[],
        leafQualifier: string,
    ): CompiledFilter {
        if (!factor.FilterExpression) {
            return { clause: null, params: {} };
        }
        let parsed: CompositeFilterDescriptor;
        try {
            parsed = JSON.parse(
                factor.FilterExpression,
            ) as CompositeFilterDescriptor;
        } catch {
            throw new Error(
                `FactorCompiler: factor ${factor.ID} has invalid FilterExpression JSON.`,
            );
        }
        // Qualify filter columns with the leaf table so the fragment survives multi-hop joins.
        return compileFilter(parsed, validColumns, leafQualifier);
    }

    /** Fail loud on factor kinds outside the v1 slice (aggregation support is enforced in buildAggregateExpression). */
    private assertSupported(factor: mjBizAppsSonarFactorEntity): void {
        if (factor.FactorType !== "Declarative" && factor.FactorType !== "ActionBacked") {
            throw new Error(
                `FactorCompiler: only Declarative and Action-backed factors are supported (got '${factor.FactorType}' for factor ${factor.ID}).`,
            );
        }
    }

    /** Build an Action-backed evaluator: bind the Action + its I/O contract from ActionParamsJSON,
     *  wire the injected ActionEngineServer runner. PerRecord only (Batch deferred). */
    private compileActionFactor(factor: mjBizAppsSonarFactorEntity): IFactorEvaluator {
        if (!factor.ActionID) {
            throw new Error(
                `FactorCompiler: Action-backed factor ${factor.ID} has no ActionID.`,
            );
        }
        if (factor.ExecutionMode === "Batch") {
            throw new Error(
                `FactorCompiler: Batch execution mode is not supported yet (factor ${factor.ID}); use PerRecord.`,
            );
        }
        if (!this.actionRunner) {
            throw new Error(
                `FactorCompiler: no ActionRunner configured — cannot compile Action-backed factor ${factor.ID}.`,
            );
        }
        const { anchorParam, asOfParam, outputParam, staticParams } = parseActionParams(
            factor.ActionParamsJSON,
        );
        const spec: ActionFactorSpec = {
            factorId: factor.ID,
            actionId: factor.ActionID,
            anchorParam,
            asOfParam,
            outputParam,
            staticParams,
            maxConcurrency: factor.MaxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
            outputMin: factor.OutputMin ?? null,
            outputMax: factor.OutputMax ?? null,
        };
        return new ActionFactorEvaluator(spec, this.actionRunner);
    }

    /**
     * Find the leaf (signal) entity and its anchor→leaf RelationshipPath. v1 uses the
     * model-scoped related entity (Factor.SourceRelatedEntityID → ModelRelatedEntity →
     * RelatedEntityID); library factors (SourceEntityID) are deferred. RelationshipPath
     * (also on ModelRelatedEntity) drives multi-hop resolution.
     */
    private async resolveSource(
        factor: mjBizAppsSonarFactorEntity,
        contextUser: UserInfo,
    ): Promise<{ leafEntity: EntityInfo; relationshipPath: string | null }> {
        if (!factor.SourceRelatedEntityID) {
            // A declarative factor reads through a model data source (SourceRelatedEntityID ->
            // ModelRelatedEntity). Distinguish the two null cases so the message is actionable:
            // a model-owned factor with no source is a misconfigured/orphaned factor (created
            // without a data source), NOT a shared "library" factor (those are ScoreModelID = NULL,
            // a deferred feature).
            throw new Error(
                factor.ScoreModelID
                    ? `FactorCompiler: factor '${factor.Name}' (${factor.ID}) has no data source — its SourceRelatedEntityID is not set. Link it to one of the model's related entities (ModelRelatedEntity); it was likely created without a source.`
                    : `FactorCompiler: factor ${factor.ID} has no ScoreModelID (shared/library factor); library factors are not supported yet.`,
            );
        }
        const md = new Metadata();
        await SonarEngineBase.Instance.Config(false, contextUser);
        let mre = SonarEngineBase.Instance.GetModelRelatedEntityById(factor.SourceRelatedEntityID);
        if (!mre) {
            const loaded = await md.GetEntityObject<mjBizAppsSonarModelRelatedEntityEntity>(
                "MJ_BizApps_Sonar: Model Related Entities",
                contextUser,
            );
            if (!(await loaded.Load(factor.SourceRelatedEntityID))) {
                throw new Error(
                    `FactorCompiler: ModelRelatedEntity ${factor.SourceRelatedEntityID} not found.`,
                );
            }
            mre = loaded;
        }
        const leafEntity = md.EntityByID(mre.RelatedEntityID);
        if (!leafEntity) {
            throw new Error(
                `FactorCompiler: related entity ${mre.RelatedEntityID} not found in metadata.`,
            );
        }
        return { leafEntity, relationshipPath: mre.RelationshipPath };
    }

    /**
     * SECURITY GATE for every table a compiled factor can reach. The compiled evaluator executes
     * raw SQL on the service connection, so neither MJ entity permissions nor Row-Level Security
     * apply at query time — this check is the only permission enforcement that path gets. Two
     * requirements, both fail-loud and entity-naming:
     *  1. scope — the entity must be a scoreable BUSINESS entity (the same `isBusinessEntity`
     *     predicate the anchor/source pickers and agent tools filter through), never MJ core or
     *     Sonar-internal plumbing (`__mj`, `__mj_BizAppsSonar`);
     *  2. permission — the CALLING user must hold Read on the entity, checked here against MJ's
     *     entity permissions because the database will not check them later.
     */
    private assertEntityReadable(entity: EntityInfo, role: string, contextUser: UserInfo): void {
        if (!isBusinessEntity(entity)) {
            throw new Error(
                `FactorCompiler: entity '${entity.Name}' (the factor's ${role}) is not a business entity — ` +
                    `framework/Sonar-internal schemas cannot be read by a factor.`,
            );
        }
        if (!contextUser) {
            throw new Error(
                `FactorCompiler: no context user supplied — cannot verify Read permission on ` +
                    `entity '${entity.Name}' (the factor's ${role}).`,
            );
        }
        // GetUserPermisions returns null on an internal error — treat that as denied (fail closed).
        const permissions = entity.GetUserPermisions(contextUser);
        if (!permissions?.CanRead) {
            throw new Error(
                `FactorCompiler: the calling user does not have Read permission on entity ` +
                    `'${entity.Name}' (the factor's ${role}), so this factor cannot be compiled.`,
            );
        }
    }

    /**
     * Resolve how the leaf reaches the anchor, in priority order:
     *   1. explicit `RelationshipPath` (the disambiguation override) → walk it;
     *   2. else a single direct FK leaf→anchor → single-hop (unchanged);
     *   3. else **auto-resolve** by BFS from the anchor (findAutoPathHops) → multi-hop.
     * The walk emits a JOIN per hop until the last entity is anchor-adjacent. Every hop is
     * many-to-one toward the anchor, so the aggregate never fans out.
     */
    private resolveJoinPath(
        leafEntity: EntityInfo,
        relationshipPath: string | null,
        anchorEntityID: string,
        contextUser: UserInfo,
    ): { joins: CompiledJoin[]; anchorKeyColumns: AnchorKeyColumn[] } {
        let hops = parseRelationshipPath(relationshipPath);
        // No explicit path + no direct FK to the anchor → try to discover the path automatically.
        if (
            hops.length === 0 &&
            leafEntity.Fields.filter((f) => f.RelatedEntityID === anchorEntityID).length === 0
        ) {
            hops = findAutoPathHops(
                new Metadata().Entities,
                anchorEntityID,
                leafEntity.ID,
            );
        }
        if (hops.length === 0) {
            return {
                joins: [],
                anchorKeyColumns: this.resolveAnchorKeyColumns(leafEntity, anchorEntityID),
            };
        }
        const md = new Metadata();
        const joins: CompiledJoin[] = [];
        let current = leafEntity;
        // Hop 1's FK lives on the leaf, referenced by its full table name; later hops reference
        // the previous join's alias.
        let leftQualifier = `[${leafEntity.SchemaName}].[${leafEntity.BaseTable}]`;
        // A final hop that lands ON the anchor names which FK column(s) point at it — the way to
        // disambiguate an entity with more than one FK to the anchor (e.g. PersonID + ShipToPersonID).
        let namedAnchorKeyColumns: AnchorKeyColumn[] | null = null;

        hops.forEach((hop, i) => {
            if (namedAnchorKeyColumns) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${i} follows a hop that already reached the anchor — the anchor hop must be last.`,
                );
            }
            // Identify the hop's target from the first named FK column; the FULL column bundle
            // (single or composite) is derived from FK metadata by resolveFkPairs.
            const fkField = current.Fields.find(
                (f) => f.Name.toLowerCase() === hop.fks[0].toLowerCase() && f.RelatedEntityID,
            );
            if (!fkField?.RelatedEntityID) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${i} — '${hop.fks[0]}' is not a foreign key on '${current.Name}'.`,
                );
            }
            if (fkField.RelatedEntityID === anchorEntityID) {
                namedAnchorKeyColumns = this.resolveNamedAnchorKeyColumns(current, hop, anchorEntityID, i);
                return;
            }
            const next = md.EntityByID(fkField.RelatedEntityID);
            if (!next) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${i} — target entity ${fkField.RelatedEntityID} not in metadata.`,
                );
            }
            // Every hop becomes a JOINed table in the compiled SQL, so it needs the same
            // scope + Read-permission gate as the anchor and the leaf (see compile()).
            this.assertEntityReadable(next, `join path (hop ${i + 1})`, contextUser);
            const alias = `h${i + 1}`;
            const qualifier = leftQualifier;
            joins.push({
                table: `[${next.SchemaName}].[${next.BaseTable}]`,
                alias,
                on: this.resolveFkPairs(current, next).map((p) => ({
                    leftRef: `${qualifier}.[${p.fkColumn}]`,
                    rightColumn: p.pkColumn,
                })),
            });
            current = next;
            leftQualifier = alias;
        });

        // After the chain, `current` is the anchor-adjacent entity — it holds the FK to the anchor
        // (named by the last hop when that hop lands on the anchor, otherwise resolved from metadata).
        return {
            joins,
            anchorKeyColumns: namedAnchorKeyColumns ?? this.resolveAnchorKeyColumns(current, anchorEntityID),
        };
    }

    /**
     * The anchor key column(s) named by a RelationshipPath hop that lands on the anchor. Every column
     * the hop names must be an FK on `fromEntity` to the anchor; a single-column anchor needs exactly
     * one, a composite anchor one per anchor PK column (matched by RelatedEntityFieldName).
     * A composite hop must name the columns of ONE foreign key: MJ field metadata doesn't group FK
     * columns into constraints, so two composite FKs to the same anchor could be mixed and not caught
     * here (resolveFkPairs has the same limit).
     */
    private resolveNamedAnchorKeyColumns(
        fromEntity: EntityInfo,
        hop: RelationshipHop,
        anchorEntityID: string,
        hopIndex: number,
    ): AnchorKeyColumn[] {
        const anchor = new Metadata().EntityByID(anchorEntityID);
        if (!anchor) {
            throw new Error(`FactorCompiler: anchor entity ${anchorEntityID} not found in metadata.`);
        }
        const named = hop.fks.map((name) => {
            const field = fromEntity.Fields.find(
                (f) => f.Name.toLowerCase() === name.toLowerCase() && f.RelatedEntityID === anchorEntityID,
            );
            if (!field) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${hopIndex} — '${name}' is not a foreign key from '${fromEntity.Name}' to the anchor '${anchor.Name}'.`,
                );
            }
            return field;
        });
        if (anchor.PrimaryKeys.length === 1) {
            if (named.length !== 1) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${hopIndex} must name exactly one foreign key to the anchor '${anchor.Name}'.`,
                );
            }
            return [{ fkColumn: named[0].Name, sqlType: this.sqlTypeForField(named[0]) }];
        }
        return anchor.PrimaryKeys.map((pk) => {
            const matches = named.filter(
                (f) => (f.RelatedEntityFieldName ?? "").toLowerCase() === pk.Name.toLowerCase(),
            );
            if (matches.length !== 1) {
                throw new Error(
                    `FactorCompiler: RelationshipPath hop ${hopIndex} must name exactly one column referencing the anchor's '${pk.Name}' (found ${matches.length}).`,
                );
            }
            return { fkColumn: matches[0].Name, sqlType: this.sqlTypeForField(matches[0]) };
        });
    }

    /**
     * The FK column(s) on the related table that point back to the anchor, resolved from MJ's
     * foreign-key metadata. Returns one entry per anchor primary-key column, ordered to match the
     * anchor PK (so it lines up with AnchorKey.values + the OPENJSON tuples):
     *   - single-column anchor → the one field whose RelatedEntityID is the anchor;
     *   - composite anchor → for each anchor PK column, the related field whose
     *     RelatedEntityFieldName references it (a multi-column FK).
     * Each column also carries its SQL type for the OPENJSON shred.
     */
    private resolveAnchorKeyColumns(
        relatedEntity: EntityInfo,
        anchorEntityID: string,
    ): AnchorKeyColumn[] {
        const anchor = new Metadata().EntityByID(anchorEntityID);
        if (!anchor) {
            throw new Error(`FactorCompiler: anchor entity ${anchorEntityID} not found in metadata.`);
        }
        // The anchor-adjacent → anchor FK bundle, surfaced as OPENJSON shred columns (with SQL types).
        return this.resolveFkPairs(relatedEntity, anchor).map((p) => ({
            fkColumn: p.fkColumn,
            sqlType: this.sqlTypeForField(p.field),
        }));
    }

    /**
     * The FK→PK column-pairs from `fromEntity` to `toEntity`, ordered by `toEntity`'s primary key —
     * the "bundle" on the child→parent arrow. Single-column FK → one pair; COMPOSITE → one per target
     * PK column, each matched to the FK field whose `RelatedEntityFieldName` references it. Throws if
     * the relationship is missing, or incomplete/ambiguous for a composite key (every PK column needs
     * exactly one referencing FK column). Shared by every hop AND the leaf→anchor resolution so the
     * matching rule is identical everywhere.
     */
    private resolveFkPairs(
        fromEntity: EntityInfo,
        toEntity: EntityInfo,
    ): { fkColumn: string; pkColumn: string; field: EntityFieldInfo }[] {
        const fks = fromEntity.Fields.filter((f) => f.RelatedEntityID === toEntity.ID);
        if (toEntity.PrimaryKeys.length === 1) {
            if (fks.length !== 1) {
                throw new Error(
                    `FactorCompiler: expected exactly one foreign key from '${fromEntity.Name}' to '${toEntity.Name}', found ${fks.length}.`,
                );
            }
            return [{ fkColumn: fks[0].Name, pkColumn: toEntity.PrimaryKeys[0].Name, field: fks[0] }];
        }
        return toEntity.PrimaryKeys.map((pk) => {
            const matches = fks.filter(
                (f) => (f.RelatedEntityFieldName ?? "").toLowerCase() === pk.Name.toLowerCase(),
            );
            if (matches.length !== 1) {
                throw new Error(
                    `FactorCompiler: '${fromEntity.Name}' must have exactly one foreign-key column referencing ` +
                        `'${toEntity.Name}' primary-key column '${pk.Name}' (found ${matches.length}) — a composite ` +
                        `relationship needs a complete, unambiguous multi-column foreign key.`,
                );
            }
            return { fkColumn: matches[0].Name, pkColumn: pk.Name, field: matches[0] };
        });
    }

    /**
     * SQL type for an FK column's OPENJSON WITH declaration. Keys are uniqueidentifier / int-family /
     * string in practice; fixed types pass through, variable-length string types use nvarchar(450)
     * (ample for any key, and the JOIN comparison is unaffected). Anything else → nvarchar(450).
     */
    private sqlTypeForField(field: { Type: string }): string {
        const t = (field.Type ?? "").toLowerCase();
        const passthrough = new Set([
            "uniqueidentifier", "int", "bigint", "smallint", "tinyint", "bit",
            "date", "datetime", "datetime2",
        ]);
        return passthrough.has(t) ? t : "nvarchar(450)";
    }

    /**
     * Resolve the factor's TimeWindow into a {@link CompiledWindow} (or null for AllTime / no
     * window). Rolling and Calendar are wired; SinceEvent and RenewalRelative are implemented in
     * the SQL layer but not yet wireable here — they need a SECOND date column (the related
     * activity date AND a distinct anchor boundary date), and the schema can't express both until
     * `Factor.DateField` lands (see roadmap). Until then the related date column is sourced from
     * `TimeWindow.AnchorDateField` as a temporary bridge.
     */
    private async resolveWindow(
        factor: mjBizAppsSonarFactorEntity,
        validColumns: string[],
        contextUser: UserInfo,
    ): Promise<CompiledWindow | null> {
        if (!factor.TimeWindowID) {
            return null;
        }
        await SonarEngineBase.Instance.Config(false, contextUser);
        let tw = SonarEngineBase.Instance.GetTimeWindowById(factor.TimeWindowID);
        if (!tw) {
            const md = new Metadata();
            const loaded = await md.GetEntityObject<mjBizAppsSonarTimeWindowEntity>(
                "MJ_BizApps_Sonar: Time Windows",
                contextUser,
            );
            if (!(await loaded.Load(factor.TimeWindowID))) {
                throw new Error(`FactorCompiler: TimeWindow ${factor.TimeWindowID} not found.`);
            }
            tw = loaded;
        }
        // "All Time" means no time bound — aggregate over the entity's full history (no date filter).
        if (tw.WindowType === "AllTime") {
            return null;
        }
        switch (tw.WindowType) {
            case "Rolling": {
                if (tw.LengthDays == null && tw.LengthMonths == null) {
                    throw new Error(`FactorCompiler: Rolling window ${tw.ID} needs LengthDays or LengthMonths.`);
                }
                const dateColumn = this.resolveRelatedDateColumn(factor, tw, validColumns);
                if (!dateColumn) return null; // no related date column → no time bound (don't mis-filter)
                return { kind: "Rolling", dateColumn, lengthDays: tw.LengthDays, lengthMonths: tw.LengthMonths };
            }
            case "Calendar": {
                const dateColumn = this.resolveRelatedDateColumn(factor, tw, validColumns);
                if (!dateColumn) return null;
                return { kind: "Calendar", dateColumn, period: this.calendarPeriod(tw) };
            }
            case "SinceEvent":
            case "RenewalRelative": {
                // Per-anchor windows need BOTH dates: the related activity date (Factor.DateField) and
                // the anchor boundary date (TimeWindow.AnchorDateField, its true §5.2 meaning).
                const dateColumn = this.requireFactorDateField(factor, validColumns);
                const anchorDateColumn = this.requireAnchorDateColumn(tw, factor.AnchorEntityID);
                return { kind: tw.WindowType, dateColumn, anchorDateColumn, offsetDays: tw.OffsetDays ?? 0 };
            }
            default:
                throw new Error(`FactorCompiler: unsupported window type '${tw.WindowType}'.`);
        }
    }

    /** The related activity-date column for Rolling/Calendar windows: Factor.DateField, falling back
     *  to TimeWindow.AnchorDateField for pre-DateField config (back-compat). Validated against the
     *  related entity's columns (typo / injection guard). Null when neither is set → no time bound. */
    private resolveRelatedDateColumn(
        factor: mjBizAppsSonarFactorEntity,
        tw: mjBizAppsSonarTimeWindowEntity,
        validColumns: string[],
    ): string | null {
        const field = factor.DateField ?? tw.AnchorDateField;
        return field ? this.requireColumn(field, validColumns, "related entity") : null;
    }

    /** Factor.DateField, required (per-anchor windows can't fall back to AnchorDateField — that names
     *  the anchor boundary here). Validated against the related entity's columns. */
    private requireFactorDateField(factor: mjBizAppsSonarFactorEntity, validColumns: string[]): string {
        if (!factor.DateField) {
            throw new Error(
                `FactorCompiler: factor ${factor.ID} uses a per-anchor window but has no DateField (the related activity-date column).`,
            );
        }
        return this.requireColumn(factor.DateField, validColumns, "related entity");
    }

    /** TimeWindow.AnchorDateField (the anchor boundary date for SinceEvent/RenewalRelative), required,
     *  validated against the ANCHOR entity's columns. */
    private requireAnchorDateColumn(tw: mjBizAppsSonarTimeWindowEntity, anchorEntityID: string): string {
        if (!tw.AnchorDateField) {
            throw new Error(
                `FactorCompiler: '${tw.WindowType}' window ${tw.ID} needs AnchorDateField (the anchor boundary date column).`,
            );
        }
        const anchor = new Metadata().EntityByID(anchorEntityID);
        if (!anchor) {
            throw new Error(`FactorCompiler: anchor entity ${anchorEntityID} not found in metadata.`);
        }
        return this.requireColumn(tw.AnchorDateField, anchor.Fields.map((f) => f.Name), "anchor entity");
    }

    /** Resolve a config-supplied column name against a real column set (case-insensitive), or throw. */
    private requireColumn(field: string, validColumns: string[], where: string): string {
        const match = validColumns.find((c) => c.toLowerCase() === field.toLowerCase());
        if (!match) {
            throw new Error(`FactorCompiler: date field '${field}' is not a column on the ${where}.`);
        }
        return match;
    }

    /** Map a Calendar window's length to a named period: 1mo → month, 3mo → quarter, 12mo → year. */
    private calendarPeriod(tw: mjBizAppsSonarTimeWindowEntity): "month" | "quarter" | "year" {
        switch (tw.LengthMonths) {
            case 1: return "month";
            case 3: return "quarter";
            case 12: return "year";
            default:
                throw new Error(
                    `FactorCompiler: Calendar window ${tw.ID} supports LengthMonths of 1 (month), 3 (quarter), or 12 (year); ` +
                        `org-specific 'terms' are not supported yet (got ${tw.LengthMonths}).`,
                );
        }
    }
}
