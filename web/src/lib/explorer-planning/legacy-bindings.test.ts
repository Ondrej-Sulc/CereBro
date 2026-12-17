import { describe, expect, it } from "vitest";
import {
  createLegacyBindingTemplate,
  getLegacyBinding,
  isLegacyBindingCurrent,
  legacyDefinitionDigest,
  resolveLegacyChoices,
  type LegacyBinding,
  type LegacyBindingEntry,
} from "./legacy-bindings";
import type { PlanSource, RouteEncounter } from "./route-types";

function fight(id: string, nodeId: string): RouteEncounter {
  return {
    id, nodeId, kind: "fight", name: "Repeat", gameId: "same", href: "/fixture",
    imageUrl: null, rarity: null, boss: nodeId === "end",
  };
}

const source: PlanSource = {
  ref: { kind: "quest", questId: "map-variant" },
  key: "quest:map-variant", version: "v1", title: "Test", explorerHref: "/fixture",
  teamLimit: 5, start: "start", end: "end", notices: [], examples: [],
  nodes: {
    start: { id: "start", next: ["left", "right"], encounterIds: [] },
    left: { id: "left", next: ["end"], encounterIds: ["l"] },
    right: { id: "right", next: ["end"], encounterIds: ["r"] },
    end: { id: "end", next: [], encounterIds: ["shared"] },
  },
  encounters: [fight("l", "left"), fight("r", "right"), fight("shared", "end")],
};

const quest = {
  id: "legacy",
  encounters: [
    { id: "a", routePathId: "path1", defenderId: 7 },
    { id: "b", routePathId: "path2", defenderId: 7 },
  ],
  routeSections: [{ id: "section", parentPathId: null, paths: [{ id: "path1" }, { id: "path2" }] }],
};

function entry(overrides: Partial<LegacyBinding> = {}): LegacyBindingEntry {
  return {
    ref: source.ref,
    binding: {
      schemaVersion: 1, sourceKey: source.key, sourceVersion: source.version,
      questPlanId: quest.id, definitionDigest: legacyDefinitionDigest(quest),
      encounters: { a: "l", b: "r" },
      paths: { section: { path1: { start: "left" }, path2: { start: "right" } } },
      ...overrides,
    },
  };
}

describe("reviewed legacy bindings", () => {
  it("uses a single exact installed variant, never the champion or labels", () => {
    const installed = entry();
    expect(getLegacyBinding(source, [installed])).toEqual(installed.binding);
    expect(isLegacyBindingCurrent(installed.binding, quest)).toBe(true);
    expect(getLegacyBinding({ ...source, version: "v2" }, [installed])).toBeNull();
    expect(getLegacyBinding({ ...source, key: "clone" }, [installed])).toBeNull();
    expect(getLegacyBinding({ ...source, ref: { kind: "quest", questId: "variant2" } }, [installed])).toBeNull();
    expect(getLegacyBinding(source, [installed, entry({ questPlanId: "other" })])).toBeNull();
    expect(getLegacyBinding(source, [installed, { ...entry(), ref: { kind: "tower", towerId: "t", blockNumber: 7 } }])).toBeNull();
    expect(getLegacyBinding(source, [entry({ definitionDigest: undefined })])).toBeNull();
    expect(getLegacyBinding(source, [])).toBeNull();
  });

  it("rejects malformed, many-valued, collapsed, stale or incomplete mappings", () => {
    for (const invalid of [
      entry({ encounters: { a: "missing", b: "r" } }),
      entry({ encounters: { a: "l", b: "l" } }),
      entry({ encounters: JSON.parse('{"a":["l","r"],"b":"r"}') }),
      entry({ encounters: JSON.parse("null") }),
      entry({ paths: JSON.parse('{"section":{"path1":null}}') }),
      entry({ paths: JSON.parse('{"section":{"path1":[]}}') }),
      entry({ aliases: JSON.parse("null") }),
      entry({ fixedChoices: JSON.parse("[]") }),
      entry({ paths: { section: { path1: { start: "end" } } } }),
      entry({ paths: { section: { path1: { left: "end" } } } }),
      entry({ paths: { section: { path1: {}, path2: { start: "left" } } } }),
      entry({ paths: { section: { path1: { start: "right" }, path2: { start: "right" } } } }),
      entry({ paths: { section: { path1: { toString: "left" } } } }),
    ]) expect(getLegacyBinding(source, [invalid])).toBeNull();
    expect(isLegacyBindingCurrent(entry({ encounters: { a: "l" } }).binding, quest)).toBe(false);
    expect(isLegacyBindingCurrent(entry({ paths: {} }).binding, quest)).toBe(false);
    expect(isLegacyBindingCurrent(entry({ definitionDigest: undefined }).binding, quest, source)).toBe(false);
    expect(isLegacyBindingCurrent(entry().binding, { ...quest, id: "clone" })).toBe(false);
    expect(isLegacyBindingCurrent(entry().binding, {
      ...quest, encounters: quest.encounters.map(e => ({ ...e, defenderId: 99 })),
    })).toBe(false);
    expect(isLegacyBindingCurrent(entry().binding, { ...quest, encounters: [...quest.encounters].reverse() })).toBe(true);
  });

  it("binds exact tower blocks separately from similarly named quests and rejects missing native IDs", () => {
    const tower: PlanSource = {
      ...source, ref: { kind: "tower", towerId: "map-variant", blockNumber: 1 }, key: "tower:map-variant:block:1",
    };
    const slot = { ref: tower.ref, binding: entry({ sourceKey: tower.key }).binding };
    expect(getLegacyBinding(tower, [slot])).toEqual(slot.binding);
    expect(getLegacyBinding(source, [slot])).toBeNull();
    expect(getLegacyBinding({ ...tower, ref: { ...tower.ref, kind: "tower", towerId: "map-variant", blockNumber: 2 } }, [slot])).toBeNull();
    expect(isLegacyBindingCurrent(slot.binding, quest, { ...tower, encounters: [] })).toBe(false);
  });

  it("proves forced sections and verifies every branch, including descendants", () => {
    const forced = {
      ...quest,
      routeSections: [
        ...quest.routeSections,
        { id: "shared", parentPathId: null, paths: [{ id: "forced" }] },
        { id: "child", parentPathId: "path1", paths: [{ id: "nested" }] },
      ],
      encounters: [
        { id: "a", routePathId: "nested", defenderId: 7 }, quest.encounters[1],
        { id: "boss", routePathId: "forced", defenderId: 8 },
      ],
    };
    const mapped = entry({
      definitionDigest: legacyDefinitionDigest(forced),
      paths: { ...entry().binding.paths, shared: { forced: {} }, child: { nested: {} } },
      encounters: { a: "l", b: "r", boss: "shared" },
    });
    expect(getLegacyBinding(source, [mapped])).toEqual(mapped.binding);
    expect(isLegacyBindingCurrent(mapped.binding, forced, source)).toBe(true);
    expect(isLegacyBindingCurrent({
      ...mapped.binding, encounters: { a: "shared", b: "r", boss: "l" },
    }, forced, source)).toBe(false);
    expect(isLegacyBindingCurrent({
      ...mapped.binding, encounters: { a: "r", b: "l", boss: "shared" },
    }, forced, source)).toBe(false);
    const cycle = { ...forced, routeSections: forced.routeSections.map(s => ({ ...s, parentPathId: "nested" })) };
    expect(isLegacyBindingCurrent({ ...mapped.binding, definitionDigest: legacyDefinitionDigest(cycle) }, cycle, source)).toBe(false);
  });

  it("requires explicit, complete aliases in mutually exclusive sibling paths", () => {
    const duplicates = { a: "shared", b: "shared" };
    const accepted = entry({ encounters: duplicates, aliases: { shared: ["b", "a"] } });
    expect(getLegacyBinding(source, [accepted])).toEqual(accepted.binding);
    expect(isLegacyBindingCurrent(accepted.binding, quest, source)).toBe(true);
    expect(isLegacyBindingCurrent({
      ...accepted.binding, encounters: { a: "l", b: "l" }, aliases: { l: ["a", "b"] },
    }, quest, source)).toBe(false);
    expect(getLegacyBinding(source, [entry({ encounters: duplicates })])).toBeNull();
    expect(getLegacyBinding(source, [entry({ encounters: duplicates, aliases: { shared: ["a"] } })])).toBeNull();
    const wrong = { ...quest, encounters: quest.encounters.map(e => ({ ...e, routePathId: "path1" })) };
    expect(isLegacyBindingCurrent({ ...accepted.binding, definitionDigest: legacyDefinitionDigest(wrong) }, wrong)).toBe(false);
  });

  it("rejects foreign, duplicate, inherited and conflicting route choices", () => {
    const binding = entry().binding;
    const a = { questRouteSectionId: "section", questRoutePathId: "path1" };
    expect(resolveLegacyChoices(binding, [a])).toEqual({ start: "left" });
    expect(resolveLegacyChoices(binding, [a, a])).toBeNull();
    expect(resolveLegacyChoices(binding, [{ ...a, questRoutePathId: "constructor" }])).toBeNull();
    expect(resolveLegacyChoices(binding, [{ ...a, questRouteSectionId: "other" }])).toBeNull();
    expect(resolveLegacyChoices({
      ...binding, paths: { ...binding.paths, other: { second: { start: "right" } } },
    }, [a, { questRouteSectionId: "other", questRoutePathId: "second" }])).toBeNull();
  });

  it("creates an unusable, definition-only review template without private data", () => {
    const privateQuest = { ...quest, playerPlans: [{ playerId: "sensitive" }], creators: ["sensitive"] };
    const template = createLegacyBindingTemplate(source, privateQuest);
    expect(template.binding.encounters).toEqual({ a: "", b: "" });
    expect(template.binding.paths).toEqual({ section: { path1: {}, path2: {} } });
    expect(template.binding.definitionDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(getLegacyBinding(source, [template])).toBeNull();
    expect(JSON.stringify(template)).not.toContain("sensitive");
  });
});
