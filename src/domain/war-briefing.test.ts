import { describe, expect, it } from "vitest";
import { briefingSchema, buildBriefings, fingerprint, publicationState, type BriefingSource } from "./war-briefing";

const assignment = {
  battlegroup: 1, playerId: "a", player: { ingameName: "A" },
  id: "f", nodeId: 31, node: { nodeNumber: 4 },
  attackerId: 1, defenderId: 2, notes: "Wait for the link",
  prefightChampions: [{ playerId: "b", championId: 3, player: { ingameName: "B" } }],
};
const war: BriefingSource = {
  season: 64, warNumber: 7, warTier: 1, enemyAlliance: null, mapType: "STANDARD",
  fights: [assignment, { ...assignment, id: "other", battlegroup: 2, notes: "Other BG" }],
  extraChampions: [{ playerId: "b", battlegroup: 1, championId: 4 }],
};

describe("My War snapshots", () => {
  it("isolates BGs and never includes other players' notes in a support briefing", () => {
    const plans = buildBriefings(war, 1);
    const a = briefingSchema.parse(plans.get("a"));
    const b = briefingSchema.parse(plans.get("b"));
    expect(a.fights.map(f => f.notes)).toEqual(["Wait for the link"]);
    expect(a.fights[0].prefights[0].provider).toBe("B");
    expect(b.tasks).toEqual([{ championId: 3, node: 4, target: "A" }]);
    expect(b.extras).toEqual([4]);
    expect(b.fights).toEqual([]);
  });

  it("detects partial releases, edits and removals without changing published data", () => {
    const plans = buildBriefings(war, 1);
    const published = [...plans].map(([playerId, s]) => ({ playerId, fingerprint: fingerprint(s) }));
    expect(publicationState(plans, [])).toBe("Draft");
    expect(publicationState(plans, published)).toBe("Published");
    expect(publicationState(plans, published.slice(1))).toBe("Unpublished changes");
    const edit = buildBriefings({ ...war, fights: [{ ...assignment, notes: "Revised" }] }, 1);
    expect(publicationState(edit, published)).toBe("Unpublished changes");
    expect(plans.get("a")?.fights[0].notes).toBe("Wait for the link");
    expect(publicationState(new Map(), published)).toBe("Unpublished changes");
  });

  it("preserves old snapshots and publication status when a fight has no mastery rules", () => {
    const old = buildBriefings(war, 1);
    const published = [...old].map(([playerId, s]) => ({ playerId, fingerprint: fingerprint(s) }));
    expect(briefingSchema.parse(old.get("a")).fights[0]).not.toHaveProperty("masteryRequirements");
    for (const masteryRequirements of [null, []]) {
      const current = buildBriefings({ ...war, fights: [{ ...assignment, masteryRequirements }] }, 1);
      expect(publicationState(current, published)).toBe("Published");
    }
  });

  it("freezes mastery rules for the attacker and detects changes without affecting prefight providers", () => {
    const rules = [
      { id: "deep-wounds", rank: 5, mode: "required" },
      { id: "recoil", rank: 0, mode: "disabled" },
      { id: "willpower", rank: 1, mode: "recommended" },
    ];
    const source = { ...war, fights: [{ ...assignment, masteryRequirements: rules }] };
    const plans = buildBriefings(source, 1);
    const published = [...plans].map(([playerId, s]) => ({ playerId, fingerprint: fingerprint(s) }));
    expect(briefingSchema.parse(plans.get("a")).fights[0].masteryRequirements).toEqual(rules);
    expect(plans.get("b")).toEqual(buildBriefings(war, 1).get("b"));
    rules[0].rank = 4;
    expect(plans.get("a")?.fights[0].masteryRequirements?.[0].rank).toBe(5);
    expect(publicationState(buildBriefings(source, 1), published)).toBe("Unpublished changes");
    expect(publicationState(buildBriefings(war, 1), published)).toBe("Unpublished changes");
  });
});
