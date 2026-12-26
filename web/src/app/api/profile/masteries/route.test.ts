import { beforeEach, expect, it, vi } from "vitest";
import { CATALOG_VERSION, MASTERIES } from "@/lib/masteries/catalog";
import { DELETE, GET, POST, PUT } from "./route";

const { requester, db } = vi.hoisted(() => ({
  requester: vi.fn(),
  db: { findMany: vi.fn(), create: vi.fn(), updateManyAndReturn: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: requester }));
vi.mock("@/lib/prisma", () => ({ prisma: { playerMasteryPreset: db } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const base = "https://example.com/api/profile/masteries";
const data = { playerId: "active", name: "Defense", ranks: { limber: 0 } };
const target = { playerId: "active", id: "preset", revision: 1 };
const row = { ...data, ...target, updatedAt: new Date("2026-12-26T00:00:00Z"), catalogVersion: CATALOG_VERSION };
const expected = {
  id: row.id, name: row.name, ranks: row.ranks, updatedAt: row.updatedAt.toISOString(),
  revision: row.revision, catalogVersion: row.catalogVersion,
};

function request(method: "GET" | "POST" | "PUT" | "DELETE", input: unknown) {
  if (method === "GET") return GET(new Request(base + "?playerId=" + input));
  return { POST, PUT, DELETE }[method](new Request(base, {
    method, headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(input),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  requester.mockResolvedValue({ id: "active" });
});

it.each([null, { id: "other", isBotAdmin: true }])("requires ownership by the active profile (%j)", async user => {
  requester.mockResolvedValue(user);
  for (const response of await Promise.all([
    request("GET", "active"), request("POST", data), request("PUT", { ...data, ...target }), request("DELETE", target),
  ])) {
    expect(response.status).toBe(user ? 409 : 401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  for (const method of Object.values(db)) expect(method).not.toHaveBeenCalled();
});

it("lists only the active player's presets, preserving previously saved ranks", async () => {
  db.findMany.mockResolvedValue([{ ...row, ranks: { retired: 2 }, catalogVersion: "prior" }]);
  const response = await request("GET", "active");
  expect(db.findMany).toHaveBeenCalledWith({
    where: { playerId: "active" }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ presets: [{ ...expected, ranks: { retired: 2 }, catalogVersion: "prior" }] });
});

it("creates sparse presets with explicit zeroes and server-assigned metadata", async () => {
  db.create.mockResolvedValue(row);
  const response = await request("POST", { ...data, name: "    Defense " });
  expect(response.status).toBe(201);
  expect(db.create).toHaveBeenCalledWith({ data: { ...data, catalogVersion: CATALOG_VERSION } });
  expect(await response.json()).toEqual({ preset: expected });
});

it("accepts every catalog rank cap and rejects values above each mastery's own limit", async () => {
  const ranks = Object.fromEntries(MASTERIES.map(node => [node.id, node.maxRank]));
  db.create.mockResolvedValue({ ...row, ranks });
  const response = await request("POST", { ...data, ranks });
  expect(await response.json()).toEqual({ preset: { ...expected, ranks } });
  for (const { id, maxRank } of MASTERIES) {
    expect((await request("POST", { ...data, ranks: { [id]: maxRank + 1 } })).status, id).toBe(400);
  }
  expect(db.create).toHaveBeenCalledTimes(1);
});

it("rejects malformed or non-JSON writes and invalid names, ranks, revisions and extra fields", async () => {
  expect((await POST(new Request(base, { method: "POST", body: JSON.stringify(data) }))).status).toBe(415);
  expect((await POST(new Request(base, {
    method: "POST", body: "{", headers: { "content-type": "application/json" },
  }))).status).toBe(400);
  for (const ranks of [
    null, [], "1", { limber: -1 }, { limber: "2" }, { limber: 1.5 }, { limber: 6 },
    { willpower: 4 }, { limber: null }, { unknown: 0 }, { constructor: 1 }, { ["__proto__"]: 0 },
  ]) expect((await request("POST", { ...data, ranks })).status).toBe(400);
  for (const name of [" ", "a".repeat(49), "a\0b"]) {
    expect((await request("PUT", { ...data, ...target, name })).status).toBe(400);
  }
  for (const revision of [0, -1, 0.1, "1", undefined, 2 ** 31]) {
    expect((await request("DELETE", { ...target, revision })).status).toBe(400);
  }
  expect((await request("POST", { ...data, catalogVersion: "foreign" })).status).toBe(400);
  expect((await request("DELETE", { ...target, OR: [] })).status).toBe(400);
  for (const method of Object.values(db)) expect(method).not.toHaveBeenCalled();
});

it("makes updates and deletes conditional on player, id and revision in a single query", async () => {
  const ranks = { limber: 5, willpower: 3 };
  db.updateManyAndReturn.mockResolvedValue([{ ...row, ranks, revision: 2 }]);
  const response = await request("PUT", { ...data, ...target, ranks });
  expect(db.updateManyAndReturn).toHaveBeenCalledWith({
    where: target, data: { name: data.name, ranks, catalogVersion: CATALOG_VERSION, revision: { increment: 1 } },
  });
  expect(await response.json()).toEqual({ preset: { ...expected, ranks, revision: 2 } });
  db.deleteMany.mockResolvedValue({ count: 1 });
  const deletion = await request("DELETE", { ...target, revision: 2 });
  expect(db.deleteMany).toHaveBeenCalledWith({ where: { ...target, revision: 2 } });
  expect(await deletion.json()).toEqual({ ok: true });
});

it("does not distinguish another player's preset from a changed or deleted one", async () => {
  db.updateManyAndReturn.mockResolvedValue([]);
  db.deleteMany.mockResolvedValue({ count: 0 });
  const edit = await request("PUT", { ...data, ...target });
  const deletion = await request("DELETE", target);
  expect(edit.status).toBe(409);
  expect(deletion.status).toBe(409);
  expect(await edit.json()).toEqual(await deletion.json());
});
