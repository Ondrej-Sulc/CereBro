import { describe, expect, it } from "vitest";
import { loadTowerBlock as challengeBlock } from "@cerebro/core/data/game-quests/tower-challenges";
import { loadTowerBlock as eventBlock } from "@cerebro/core/data/game-quests/tower-events";
import { pickCandidates } from "../../components/game-quests/planning/pick-candidates";
import { guideLabels } from "../../components/game-quests/planning/plan-ui";
import { startDraft } from "../../components/game-quests/planning/run-draft";
import { ruleDigest } from "../explorer-quest-runs/records";
import type { RunChampion, RunProgress } from "../explorer-quest-runs/types";
import { validateRunProgress } from "../explorer-quest-runs/validation";
import { projectTowerSource } from "./graph";
import { basePlanGuide, effectiveTeamLimit } from "./guide-rules";
import { resolveRoute } from "./route";

const stellar: RunChampion = {
  id: 1, gameId: "green_goblin_stellar", name: "Green Goblin (Stellar-Forged)", class: "SCIENCE",
  slug: null, imageUrl: null, tags: [], tagRefs: [], obtainable: [6, 7],
  owned: [{ stars: 6, rank: 5 }, { stars: 7, rank: 1 }],
};
const catalog = [stellar, { ...stellar, id: 2, gameId: "green_goblin" }];

async function goblinBlock(blockNumber: number) {
  const tower = { id: "event_ggsfa1", name: "Green Goblin (Stellar-Forged)", blockNumbers: [1, 2] };
  const block = await eventBlock(tower.id, blockNumber);
  if (!block) throw new Error("Missing Goblin block");
  return projectTowerSource({ tower, block, floors: [...block.floors] });
}

async function sagaBlock(blockNumber: number) {
  const tower = { id: "challenge_saga", name: "Saga Showcase", blockNumbers: [1, 2, 3, 4, 5, 6] };
  const block = await challengeBlock(tower.id, blockNumber);
  if (!block) throw new Error("Missing Saga block");
  return projectTowerSource({ tower, block, floors: [...block.floors] });
}

function progress(fight: string, championId: number, stars: number): RunProgress {
  return {
    choices: {}, inactiveChoices: {}, synergyChampionIds: [],
    selections: { [fight]: { counter: { championId, stars }, prefight: null, revivesUsed: 0 } },
  };
}

describe("Tower attacker restrictions", () => {
  it.each([1, 2])("requires the exact 7★ Stellar-Forged copy in the picker and on save for block %i", async number => {
    const source = await goblinBlock(number);
    const guide = basePlanGuide(source);
    const fight = source.encounters[0].id;
    const draft = startDraft(source, guide, [], { fight });
    expect(guideLabels(guide)).toEqual(["7★ Green Goblin (Stellar-Forged)"]);
    expect(source.notices).toEqual(["7★ Green Goblin (Stellar-Forged) only."]);
    const { candidates } = pickCandidates(catalog, draft, "counter", effectiveTeamLimit(source, guide), undefined, { ownedOnly: true });
    const reason = "Choose 7★ Green Goblin (Stellar-Forged).";
    expect(candidates[0].copies.map(copy => [copy.stars, copy.error])).toEqual([[7, null], [6, reason]]);
    expect(candidates[1].reason).toBe(reason);
    const save = (id: number, stars: number) => validateRunProgress(source, guide, progress(fight, id, stars), catalog);
    expect(save(1, 7)).toEqual(progress(fight, 1, 7));
    expect(() => save(1, 6)).toThrow(reason);
    expect(() => save(2, 7)).toThrow(reason);
  });

  it("keeps pinned links readable and lets an old selection be repaired without copying its exemption", async () => {
    const source = await goblinBlock(1);
    const guide = basePlanGuide(source);
    const route = resolveRoute(source);
    const fight = route.encounters[0].id;
    expect(source.version).toBe("662e2020ffddc46ebeaf3ec4507c1a11c79e9c6011665718a58f981d7e7011c5");
    expect(ruleDigest(source, guide, route)).toBe(ruleDigest(source, { ...guide, towerRestriction: undefined }, route));
    const saved = progress(fight, 2, 6);
    const edit = (next: RunProgress, recheckEligibility = false) =>
      validateRunProgress(source, guide, next, catalog, saved, { recheckEligibility });
    expect(edit(saved)).toEqual(saved);
    expect(edit(progress(fight, 1, 7))).toEqual(progress(fight, 1, 7));
    expect(() => edit(progress(fight, 2, 7))).toThrow(/7★ Green Goblin/);
    expect(() => edit(saved, true)).toThrow(/7★ Green Goblin/);
  });

  it("does not generalize a recorded event rule to another block, tower or raw token", async () => {
    const source = await goblinBlock(1);
    const ref = { kind: "tower" as const, towerId: "event_ggsfa1", blockNumber: 1 };
    for (const change of [
      { ref: { ...ref, blockNumber: 3 } }, { ref: { ...ref, towerId: "other" } },
      { heroRestrictions: "green_goblin_stellar" }, { encounters: [...source.encounters, ...source.encounters] },
    ]) expect(basePlanGuide({ ...source, ...change }).towerRestriction).toBeUndefined();
  });

  it.each([
    { block: 1, tag: "Meteor", other: "Water", version: "0daffd5e711f7aa268a716ff55e5af23167488d78506475d1d28fcff746d5da7" },
    { block: 4, tag: "Water", other: "Meteor", version: "b867a673431869eeeeea371e116e5a49102aba3a31fdc2f9f43115f8a8ab36f2" },
  ])("checks current #$tag membership on every floor of Saga block $block", async ({ block, tag, other, version }) => {
    const source = await sagaBlock(block);
    const guide = basePlanGuide(source);
    const route = resolveRoute(source);
    const reason = `Choose a champion with the #${tag} tag.`;
    // Same class for every candidate. Synthetic IDs exercise live tags independent of any fixed release roster.
    const champions = [[tag], [other], [], [tag, other], [`${tag}fall`]].map((tags, i): RunChampion => ({
      ...stellar, gameId: `test_${i}`, id: i + 1, class: "MYSTIC", tags,
      tagRefs: tags.map(name => ({ name, id: name === tag ? 10 : 20 })),
      owned: i === 0 || i === 2 ? [{ stars: 6, rank: 4 }] : [],
    }));
    const draft = startDraft(source, guide, [], { fight: route.encounters[0].id });
    const { candidates } = pickCandidates(champions, draft, "counter", effectiveTeamLimit(source, guide));
    expect(candidates.map(c => c.reason)).toEqual([null, reason, reason, null, reason]);
    expect(guideLabels(guide)).toEqual([`#${tag} attackers`]);
    expect(source.notices).toEqual([`#${tag} attackers only.`]);
    expect(source.version).toBe(version);
    expect(ruleDigest(source, guide, route)).toBe(ruleDigest(source, { ...guide, towerRestriction: undefined }, route));
    for (const { id } of route.encounters) {
      const save = (champion: number, stars: number) =>
        validateRunProgress(source, guide, progress(id, champion, stars), champions);
      expect(save(1, 6)).toEqual(progress(id, 1, 6));
      expect(save(4, 7)).toEqual(progress(id, 4, 7));
      expect(() => save(2, 7)).toThrow(reason);
      expect(() => save(3, 6)).toThrow(reason);
    }
    expect(basePlanGuide({ ...source, heroRestrictions: `aw_${other.toLowerCase()}` }).towerRestriction).toBeUndefined();
  });

  it.each([2, 3, 5, 6])("does not mistake the tactic modifiers in Saga block %i for gates", async number => {
    const source = await sagaBlock(number);
    expect(source.notices).toEqual([]);
    expect(basePlanGuide(source).towerRestriction).toBeUndefined();
  });
});
