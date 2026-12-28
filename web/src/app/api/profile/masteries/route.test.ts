import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";
import { CATALOG_VERSION, MASTERIES } from "@/lib/masteries/catalog";
import { DELETE, GET, POST, PUT } from "./route";

const { requester, db, transaction } = vi.hoisted(() => ({
  requester: vi.fn(),
  db: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  transaction: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: requester }));
vi.mock("@/lib/prisma", () => ({ prisma: { playerMasteryPreset: db, $transaction: transaction } }));
vi.mock("@/lib/with-request-context", () => ({ withRouteContext: (handler: unknown) => handler }));

const base = "https://example.com/api/profile/masteries";
const data = { playerId: "active", name: "Defense", ranks: { limber: 0 }, isDefense: false };
const create = { ...data, slot: 1 };
const target = { playerId: "active", id: "preset", revision: 1 };
const row = { ...create, ...target, updatedAt: new Date("2026-12-26T00:00:00Z"), catalogVersion: CATALOG_VERSION };
const expected = {
  id: row.id, name: row.name, ranks: row.ranks, updatedAt: row.updatedAt.toISOString(),
  revision: row.revision, catalogVersion: row.catalogVersion, slot: 1, isDefense: false,
};

function dbError(code: string) {
  return new Prisma.PrismaClientKnownRequestError("write conflict", { code, clientVersion: "test" });
}

function request(method: "GET" | "POST" | "PUT" | "DELETE", input: unknown) {
  if (method === "GET") return GET(new Request(base + "?playerId=" + input));
  return { POST, PUT, DELETE }[method](new Request(base, {
    method, headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(input),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  requester.mockResolvedValue({ id: "active" });
  transaction.mockImplementation(callback => callback({ playerMasteryPreset: db }));
  db.findMany.mockResolvedValue([row]);
});

it.each([null, { id: "other", isBotAdmin: true }])("requires ownership by the active profile (%j)", async user => {
  requester.mockResolvedValue(user);
  for (const response of await Promise.all([
    request("GET", "active"), request("POST", create), request("PUT", { ...data, ...target }), request("DELETE", target),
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
    where: { playerId: "active" }, orderBy: { slot: "asc" },
  });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ presets: [{ ...expected, ranks: { retired: 2 }, catalogVersion: "prior" }] });
});

it("creates sparse presets with explicit zeroes and server-assigned metadata", async () => {
  db.create.mockResolvedValue(row);
  const response = await request("POST", { ...create, name: "    Defense " });
  expect(response.status).toBe(201);
  expect(db.create).toHaveBeenCalledWith({ data: { ...create, catalogVersion: CATALOG_VERSION } });
  expect(db.updateMany).not.toHaveBeenCalled();
  expect(await response.json()).toEqual({ preset: expected, presets: [expected] });
});

it("accepts every catalog rank cap and rejects values above each mastery's own limit", async () => {
  const ranks = Object.fromEntries(MASTERIES.map(node => [node.id, node.maxRank]));
  db.create.mockResolvedValue({ ...row, ranks });
  db.findMany.mockResolvedValue([{ ...row, ranks }]);
  const response = await request("POST", { ...create, ranks });
  expect(await response.json()).toEqual({ preset: { ...expected, ranks }, presets: [{ ...expected, ranks }] });
  for (const { id, maxRank } of MASTERIES) {
    expect((await request("POST", { ...create, ranks: { [id]: maxRank + 1 } })).status, id).toBe(400);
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
  ]) expect((await request("POST", { ...create, ranks })).status).toBe(400);
  for (const name of [" ", "a".repeat(49), "a\0b"]) {
    expect((await request("PUT", { ...data, ...target, name })).status).toBe(400);
  }
  for (const revision of [0, -1, 0.1, "1", undefined, 2 ** 31]) {
    expect((await request("DELETE", { ...target, revision })).status).toBe(400);
  }
  for (const slot of [0, 4, 1.5, "1", null, undefined]) {
    expect((await request("POST", { ...create, slot })).status).toBe(400);
  }
  for (const isDefense of [0, "false", null, undefined]) {
    expect((await request("POST", { ...create, isDefense })).status).toBe(400);
    expect((await request("PUT", { ...data, ...target, isDefense })).status).toBe(400);
  }
  expect((await request("PUT", { ...create, ...target })).status).toBe(400);
  expect((await request("POST", { ...create, catalogVersion: "foreign" })).status).toBe(400);
  expect((await request("DELETE", { ...target, OR: [] })).status).toBe(400);
  for (const method of Object.values(db)) expect(method).not.toHaveBeenCalled();
});

it("makes updates and deletes conditional on player, id and revision in a single query", async () => {
  const ranks = { limber: 5, willpower: 3 };
  db.update.mockResolvedValue({ ...row, ranks, revision: 2 });
  db.findMany.mockResolvedValue([{ ...row, ranks, revision: 2 }]);
  const response = await request("PUT", { ...data, ...target, ranks });
  expect(db.updateMany).not.toHaveBeenCalled();
  expect(db.update).toHaveBeenCalledWith({
    where: target, data: { name: data.name, ranks, isDefense: false, catalogVersion: CATALOG_VERSION, revision: { increment: 1 } },
  });
  const updated = { ...expected, ranks, revision: 2 };
  expect(await response.json()).toEqual({ preset: updated, presets: [updated] });
  db.deleteMany.mockResolvedValue({ count: 1 });
  const deletion = await request("DELETE", { ...target, revision: 2 });
  expect(db.deleteMany).toHaveBeenCalledWith({ where: { ...target, revision: 2 } });
  expect(await deletion.json()).toEqual({ ok: true });
});

it("does not distinguish another player's preset from a changed or deleted one", async () => {
  db.update.mockRejectedValue(dbError("P2025"));
  db.deleteMany.mockResolvedValue({ count: 0 });
  const edit = await request("PUT", { ...data, ...target });
  const deletion = await request("DELETE", target);
  expect(edit.status).toBe(409);
  expect(deletion.status).toBe(409);
  expect(await edit.json()).toEqual(await deletion.json());
});

it.each(["POST", "PUT"] as const)("moves defense in one transaction on %s and returns the displaced revision", async method => {
  const revision = method === "POST" ? 1 : 2;
  const input = method === "POST" ? create : { ...data, ...target };
  const save = method === "POST" ? db.create : db.update;
  const prior = { id: "previous", slot: 3, revision: 6, isDefense: false };
  const current = { ...row, isDefense: true, revision };
  save.mockResolvedValue(current);
  db.findMany.mockResolvedValue([current, { ...row, ...prior }]);
  const response = await request(method, { ...input, isDefense: true });
  expect(transaction).toHaveBeenCalledOnce();
  expect(db.updateMany).toHaveBeenCalledWith({
    where: { playerId: "active", isDefense: true, ...(method === "PUT" && { id: { not: "preset" } }) },
    data: { isDefense: false, revision: { increment: 1 } },
  });
  expect(db.updateMany).toHaveBeenCalledBefore(save);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ isDefense: true }) }));
  const preset = { ...expected, isDefense: true, revision };
  expect(await response.json()).toEqual({ preset, presets: [preset, { ...expected, ...prior }] });
});

it.each(["P2002", "P2034"])("reports a concurrent slot or defense conflict (%s) and aborts the transaction", async code => {
  db.create.mockRejectedValue(dbError(code));
  const response = await request("POST", { ...create, isDefense: true });
  expect(response.status).toBe(409);
  await expect(transaction.mock.results[0].value).rejects.toMatchObject({ code });
  expect(db.findMany).not.toHaveBeenCalled();
});

it("rolls back clearing the prior defense when the target is stale", async () => {
  db.update.mockRejectedValue(dbError("P2025"));
  const response = await request("PUT", { ...data, ...target, isDefense: true });
  expect(response.status).toBe(409);
  expect(db.updateMany).toHaveBeenCalledBefore(db.update);
  await expect(transaction.mock.results[0].value).rejects.toMatchObject({ code: "P2025" });
});
