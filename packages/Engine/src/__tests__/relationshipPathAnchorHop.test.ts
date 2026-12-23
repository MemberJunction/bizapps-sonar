import { describe, it, expect, vi } from "vitest";
import type { EntityInfo, UserInfo } from "@memberjunction/core";

/**
 * A RelationshipPath hop that lands ON the anchor names the anchor key column(s) instead of adding
 * a join — the way to score a source with more than one FK to the anchor (Orders Event Order Lines:
 * PersonID + ShipToPersonID → People). Metadata is an in-memory entity list.
 */

interface FakeField {
    Name: string;
    Type: string;
    RelatedEntityID: string | null;
    RelatedEntityFieldName?: string | null;
}
interface FakeEntity {
    ID: string;
    Name: string;
    SchemaName: string;
    BaseTable: string;
    PrimaryKeys: { Name: string }[];
    Fields: FakeField[];
    GetUserPermisions: () => { CanRead: boolean };
}

function fk(name: string, relatedEntityID: string, relatedEntityFieldName: string | null = null): FakeField {
    return { Name: name, Type: "uniqueidentifier", RelatedEntityID: relatedEntityID, RelatedEntityFieldName: relatedEntityFieldName };
}
function entity(id: string, name: string, pks: string[], fields: FakeField[]): FakeEntity {
    return {
        ID: id,
        Name: name,
        SchemaName: "__mj_BizAppsTest",
        BaseTable: name.replace(/\W/g, ""),
        PrimaryKeys: pks.map((Name) => ({ Name })),
        Fields: [...pks.map((Name) => ({ Name, Type: "uniqueidentifier", RelatedEntityID: null })), ...fields],
        GetUserPermisions: () => ({ CanRead: true }),
    };
}

const PEOPLE = "people";
const HEADERS = "order-headers";
const LINES = "event-order-lines";
const TENANT_MEMBERS = "tenant-members";
const ENROLLMENTS = "enrollments";

const entities: FakeEntity[] = [
    entity(PEOPLE, "People", ["ID"], []),
    entity(HEADERS, "Order Headers", ["ID"], [fk("BillToPersonID", PEOPLE), fk("ShipToPersonID", PEOPLE)]),
    entity(LINES, "Event Order Lines", ["ID"], [
        fk("PersonID", PEOPLE),
        fk("ShipToPersonID", PEOPLE),
        fk("OrderHeaderID", HEADERS),
    ]),
    entity(TENANT_MEMBERS, "Tenant Members", ["TenantID", "MemberNo"], []),
    entity(ENROLLMENTS, "Enrollments", ["ID"], [
        fk("TenantID", TENANT_MEMBERS, "TenantID"),
        fk("MemberNo", TENANT_MEMBERS, "MemberNo"),
        fk("PersonID", PEOPLE),
    ]),
];

vi.mock("@memberjunction/core", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@memberjunction/core")>();
    return {
        ...actual,
        LogStatus: () => undefined,
        Metadata: class {
            get Entities() {
                return entities;
            }
            EntityByID(id: string) {
                return entities.find((e) => e.ID === id) ?? null;
            }
        },
    };
});

vi.mock("@mj-biz-apps/sonar-entities", () => ({ SonarEngineBase: { Instance: {} } }));

import { FactorCompiler } from "../factors/FactorCompiler";

const user = {} as UserInfo;

function resolve(leafID: string, path: string | null, anchorID = PEOPLE) {
    const leaf = entities.find((e) => e.ID === leafID) as unknown as EntityInfo;
    return new FactorCompiler()["resolveJoinPath"](leaf, path, anchorID, user);
}

describe("RelationshipPath anchor hop", () => {
    it("still refuses a source with two FKs to the anchor and no path (regression)", () => {
        expect(() => resolve(LINES, null)).toThrow(/expected exactly one foreign key .* found 2/);
    });

    it("names PersonID: no join, anchor key PersonID", () => {
        const result = resolve(LINES, '[{"fk":"PersonID"}]');
        expect(result.joins).toEqual([]);
        expect(result.anchorKeyColumns).toEqual([{ fkColumn: "PersonID", sqlType: "uniqueidentifier" }]);
    });

    it("names ShipToPersonID: anchor key ShipToPersonID", () => {
        expect(resolve(LINES, '[{"fk":"ShipToPersonID"}]').anchorKeyColumns).toEqual([
            { fkColumn: "ShipToPersonID", sqlType: "uniqueidentifier" },
        ]);
    });

    it("matches the name case-insensitively and keeps the metadata spelling", () => {
        expect(resolve(LINES, '[{"fk":"personid"}]').anchorKeyColumns[0].fkColumn).toBe("PersonID");
    });

    it("ends a multi-hop path: one join, then the named key on the joined entity", () => {
        const result = resolve(LINES, '[{"fk":"OrderHeaderID"},{"fk":"BillToPersonID"}]');
        expect(result.joins).toHaveLength(1);
        expect(result.joins[0].alias).toBe("h1");
        expect(result.anchorKeyColumns).toEqual([{ fkColumn: "BillToPersonID", sqlType: "uniqueidentifier" }]);
    });

    it("refuses a hop after the anchor hop", () => {
        expect(() => resolve(LINES, '[{"fk":"PersonID"},{"fk":"PersonID"}]')).toThrow(/already reached the anchor/);
    });

    it("refuses naming two FKs for a single-column anchor", () => {
        expect(() => resolve(LINES, '[{"fks":["PersonID","ShipToPersonID"]}]')).toThrow(/exactly one foreign key to the anchor/);
    });

    it("refuses a named column that is not an FK to the anchor", () => {
        expect(() => resolve(ENROLLMENTS, '[{"fks":["TenantID","PersonID"]}]', TENANT_MEMBERS)).toThrow(
            /'PersonID' is not a foreign key from 'Enrollments' to the anchor/,
        );
    });

    it("orders a composite anchor key by the anchor's PK, whatever order the hop names them", () => {
        expect(resolve(ENROLLMENTS, '[{"fks":["MemberNo","TenantID"]}]', TENANT_MEMBERS).anchorKeyColumns).toEqual([
            { fkColumn: "TenantID", sqlType: "uniqueidentifier" },
            { fkColumn: "MemberNo", sqlType: "uniqueidentifier" },
        ]);
    });

    it("refuses a composite anchor hop that misses a PK column", () => {
        expect(() => resolve(ENROLLMENTS, '[{"fk":"TenantID"}]', TENANT_MEMBERS)).toThrow(/referencing the anchor's 'MemberNo' \(found 0\)/);
    });
});
