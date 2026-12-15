/**
 * Kendo-compatible filter descriptors — the same shape MJ stores in UserView.FilterState
 * and that the Angular filter-builder UI emits. We re-declare the types here (rather than
 * depend on the UI package) so the engine stays server-only. `compileFilter` turns this
 * data into a PARAMETERIZED SQL WHERE fragment — values never touch the SQL string, which
 * is our injection-safety upgrade over MJ's inline GenerateWhereClause.
 */

export type FilterLogic = "and" | "or";

export type FilterOperator =
    | "eq"
    | "neq"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "contains"
    | "doesnotcontain"
    | "startswith"
    | "endswith"
    | "isnull"
    | "isnotnull"
    | "isempty"
    | "isnotempty";

/** A filter value as it arrives from JSON (dates come through as ISO strings). */
export type FilterValue = string | number | boolean | null;

/** A single leaf condition: compare one column to a value. */
export interface FilterDescriptor {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    field: string;
    operator: FilterOperator;
    value?: FilterValue;
}

/** A group of conditions combined with and/or; nestable to any depth. */
export interface CompositeFilterDescriptor {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    logic: FilterLogic;
    filters: Array<FilterDescriptor | CompositeFilterDescriptor | RelatedExistsDescriptor>;
}

/** The two related-record operators: the anchor has (or has no) matching related row. */
export type RelatedExistsOperator = "exists" | "notexists";

/**
 * "The anchor has a related record" — a leaf that tests ANOTHER entity, not one of the filtered
 * entity's own columns. E.g. People that have a Member Profile:
 *   `{ "relatedEntity": "MoreCheese: Member Profiles", "operator": "exists" }`
 * The related entity must reach the anchor through ONE foreign key (the same single-FK rule a
 * factor's leaf follows); `foreignKey` names it when the related entity has several. `filter`
 * narrows the related rows by their own columns ("has an ACTIVE membership").
 *
 * Only meaningful where the caller can resolve entity metadata — the population filter. A factor's
 * FilterExpression has no resolver, so a related leaf there fails loud rather than being ignored.
 */
export interface RelatedExistsDescriptor {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    relatedEntity: string;
    operator: RelatedExistsOperator;
    foreignKey?: string;
    filter?: CompositeFilterDescriptor;
}

/** A related-exists leaf resolved against metadata: where the related rows live and how they join. */
export interface ResolvedRelatedSource {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    /** Bracket-quoted related base table, e.g. "[morecheese_members].[MemberProfile]". */
    table: string;
    /** FK column on the related table that points at the anchor. */
    fkColumn: string;
    /** The filtered (anchor) entity's primary-key column the FK references. */
    anchorKeyColumn: string;
    /** The related table's real base-table columns, for validating the nested filter. */
    validColumns: string[];
}

/** Resolves a related-exists leaf to SQL-ready pieces (metadata I/O lives with the caller). */
export type RelatedExistsResolver = (node: RelatedExistsDescriptor) => ResolvedRelatedSource;

/** Optional compile settings. */
export interface CompileFilterOptions {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    /** Enables related-exists leaves. Absent → such a leaf throws. */
    relatedResolver?: RelatedExistsResolver;
}

/** The output of compiling a filter: a WHERE fragment plus the parameters it references. */
export interface CompiledFilter {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    /** Parenthesized WHERE fragment, or null when there is no filter. */
    clause: string | null;
    /** Parameter name → value, passed to ExecuteSQL alongside @asOf. */
    params: Record<string, FilterValue>;
}

const COMPARISON_SQL: Record<string, string> = {
    eq: "=",
    neq: "<>",
    gt: ">",
    gte: ">=",
    lt: "<",
    lte: "<=",
};
const NULL_OPERATORS = new Set(["isnull", "isnotnull", "isempty", "isnotempty"]);
const LIKE_OPERATORS = new Set([
    "contains",
    "doesnotcontain",
    "startswith",
    "endswith",
]);

/** Mutable accumulator threaded through the recursive walk so parameter names stay unique. */
interface BuildContext {
    validColumns: string[];
    params: Record<string, FilterValue>;
    counter: { next: number };
    /** Leaf-table handle prefixed onto every column (e.g. "[CRM].[Activity]"), or "" for unqualified.
     *  Set for the set-based join query (where a bare column can be ambiguous); empty for the
     *  single-entity RunView/inline path. */
    columnQualifier: string;
    /** Resolves related-exists leaves; absent where they aren't allowed. */
    relatedResolver?: RelatedExistsResolver;
    /** Counter for related-subquery aliases (sx0, sx1, …), shared across the whole tree. */
    aliasCounter: { next: number };
}

/**
 * Compile a Kendo filter tree into a parameterized WHERE fragment. Every field is validated
 * against the related entity's real columns (typo + injection guard) and every value is
 * parameterized. Returns a null clause when there is no filter.
 *
 * `columnQualifier` (optional) prefixes each column with the leaf table's handle so the fragment is
 * safe to splice into a multi-hop join query; omit it for the single-entity path where a bare column
 * name can't be ambiguous.
 */
export function compileFilter(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    filter: CompositeFilterDescriptor | null,
    validColumns: string[],
    columnQualifier: string = "",
    options: CompileFilterOptions = {},
): CompiledFilter {
    if (!filter) {
        return { clause: null, params: {} };
    }
    // Fail loud on a malformed descriptor (valid JSON but wrong shape) instead of crashing with a
    // cryptic TypeError on `.filters.length` deeper in.
    if (!Array.isArray(filter.filters)) {
        throw new Error("compileFilter: filter must have a 'filters' array.");
    }
    if (filter.filters.length === 0) {
        return { clause: null, params: {} };
    }
    const ctx: BuildContext = {
        validColumns,
        params: {},
        counter: { next: 0 },
        columnQualifier,
        relatedResolver: options.relatedResolver,
        aliasCounter: { next: 0 },
    };
    return { clause: buildGroup(filter, ctx), params: ctx.params };
}

/**
 * Compile a filter to an INLINE WHERE string (escaped literals, no parameters). Use this only
 * where parameter binding isn't available — e.g. RunView.ExtraFilter; prefer `compileFilter` +
 * params for set-based SQL. Field names are still validated by `compileFilter`; values are
 * escaped here (strings single-quoted with doubled quotes, booleans as 1/0). Returns null when
 * there is no filter.
 */
export function compileFilterInline(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    filter: CompositeFilterDescriptor | null,
    validColumns: string[],
    options: CompileFilterOptions = {},
): string | null {
    const { clause, params } = compileFilter(filter, validColumns, "", options);
    if (!clause) {
        return null;
    }
    return clause.replace(/@f\d+/g, (placeholder) =>
        sqlLiteral(params[placeholder.slice(1)]),
    );
}

/** Render a filter value as an escaped SQL literal for inline use. */
function sqlLiteral(value: FilterValue | undefined): string {
    if (value === null || value === undefined) {
        return "NULL";
    }
    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new Error(`compileFilter: numeric filter value must be finite (got ${value}).`);
        }
        return String(value);
    }
    if (typeof value === "boolean") {
        return value ? "1" : "0";
    }
    return `'${String(value).replace(/'/g, "''")}'`;
}

type FilterNode = FilterDescriptor | CompositeFilterDescriptor | RelatedExistsDescriptor;

function isComposite(node: FilterNode): node is CompositeFilterDescriptor {
    return "logic" in node && "filters" in node;
}

/** True for a related-exists leaf (it names another entity instead of a field). */
export function isRelatedExists(node: FilterNode): node is RelatedExistsDescriptor {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return "relatedEntity" in node;
}

/** True when any node in the tree is a related-exists leaf (e.g. so a UI that can't author one
 *  knows not to overwrite it). */
export function filterHasRelatedExists(filter: CompositeFilterDescriptor | null): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (!filter || !Array.isArray(filter.filters)) return false;
    return filter.filters.some((n) => isRelatedExists(n) || (isComposite(n) && filterHasRelatedExists(n)));
}

/** Combine a group's children with AND/OR, wrapped in parentheses to preserve precedence. */
function buildGroup(group: CompositeFilterDescriptor, ctx: BuildContext): string {
    if (group.filters.length === 0) {
        throw new Error("compileFilter: empty filter group.");
    }
    const parts = group.filters.map((node) => {
        if (isComposite(node)) return buildGroup(node, ctx);
        if (isRelatedExists(node)) return buildRelatedExists(node, ctx);
        return buildLeaf(node, ctx);
    });
    const joiner = group.logic === "or" ? " OR " : " AND ";
    return `(${parts.join(joiner)})`;
}

/**
 * Translate a related-exists leaf into an uncorrelated semi-join:
 *   `[AnchorPK] IN (SELECT sx0.[FK] FROM [schema].[Related] sx0 WHERE sx0.[FK] IS NOT NULL AND (...))`
 * Uncorrelated on purpose: the fragment lands in a RunView ExtraFilter whose FROM is unaliased (and
 * may be a layered view rather than the entity's BaseView), so it cannot name the outer row. The
 * `IS NOT NULL` makes `NOT IN` safe — one NULL FK would otherwise empty the whole population.
 * Nested conditions are qualified by the subquery alias and share this tree's parameter counter.
 */
function buildRelatedExists(node: RelatedExistsDescriptor, ctx: BuildContext): string {
    if (!ctx.relatedResolver) {
        throw new Error(
            `compileFilter: a related-record condition ('${node.relatedEntity}') is only supported in a model's population filter.`,
        );
    }
    if (node.operator !== "exists" && node.operator !== "notexists") {
        throw new Error(`compileFilter: related-record operator must be 'exists' or 'notexists' (got '${node.operator}').`);
    }
    const source = ctx.relatedResolver(node);
    const alias = `sx${ctx.aliasCounter.next++}`;
    const fk = `${alias}.[${source.fkColumn}]`;
    const where = [`${fk} IS NOT NULL`];
    if (node.filter && Array.isArray(node.filter.filters) && node.filter.filters.length > 0) {
        // Related columns only, and no further nesting: the inner context has no resolver.
        const inner: BuildContext = { ...ctx, validColumns: source.validColumns, columnQualifier: alias, relatedResolver: undefined };
        where.push(buildGroup(node.filter, inner));
    }
    const key = ctx.columnQualifier ? `${ctx.columnQualifier}.[${source.anchorKeyColumn}]` : `[${source.anchorKeyColumn}]`;
    const not = node.operator === "notexists" ? "NOT " : "";
    return `${key} ${not}IN (SELECT ${fk} FROM ${source.table} ${alias} WHERE ${where.join(" AND ")})`;
}

/** Translate one leaf condition into a SQL predicate, registering any parameter it needs. */
function buildLeaf(leaf: FilterDescriptor, ctx: BuildContext): string {
    const name = requireColumn(leaf.field, ctx.validColumns);
    const column = ctx.columnQualifier ? `${ctx.columnQualifier}.[${name}]` : `[${name}]`;

    if (NULL_OPERATORS.has(leaf.operator)) {
        const negated =
            leaf.operator === "isnotnull" || leaf.operator === "isnotempty";
        return `${column} IS ${negated ? "NOT " : ""}NULL`;
    }

    if (LIKE_OPERATORS.has(leaf.operator)) {
        const param = addParam(ctx, likePattern(leaf));
        const not = leaf.operator === "doesnotcontain" ? "NOT " : "";
        return `${column} ${not}LIKE ${param}`;
    }

    const sqlOp = COMPARISON_SQL[leaf.operator];
    if (!sqlOp) {
        throw new Error(
            `compileFilter: unsupported operator '${leaf.operator}'.`,
        );
    }
    return `${column} ${sqlOp} ${addParam(ctx, requireValue(leaf))}`;
}

/** Register a value as the next @fN parameter and return its placeholder. */
function addParam(ctx: BuildContext, value: FilterValue): string {
    const name = `f${ctx.counter.next++}`;
    ctx.params[name] = value;
    return `@${name}`;
}

/** Resolve a field name to a real column (case-insensitive), preserving canonical casing. */
function requireColumn(field: string, validColumns: string[]): string {
    const match = validColumns.find(
        (c) => c.toLowerCase() === field.toLowerCase(),
    );
    if (!match) {
        throw new Error(
            `compileFilter: field '${field}' is not a column on the related entity.`,
        );
    }
    return match;
}

/** A value-taking operator must have a non-null value. */
function requireValue(leaf: FilterDescriptor): FilterValue {
    if (leaf.value === undefined || leaf.value === null) {
        throw new Error(
            `compileFilter: operator '${leaf.operator}' on '${leaf.field}' requires a value.`,
        );
    }
    return leaf.value;
}

/** Build the LIKE pattern string (the wildcards live in the parameter value, not the SQL). */
function likePattern(leaf: FilterDescriptor): string {
    const value = requireValue(leaf);
    if (typeof value !== "string") {
        throw new Error(
            `compileFilter: operator '${leaf.operator}' on '${leaf.field}' requires a string value.`,
        );
    }
    switch (leaf.operator) {
        case "startswith":
            return `${value}%`;
        case "endswith":
            return `%${value}`;
        default: // contains / doesnotcontain
            return `%${value}%`;
    }
}
