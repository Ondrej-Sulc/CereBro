// Run with the two Strongest Team research exports as arguments. No player data.
import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { heroes, rules } = read(process.argv[2]);
const { ownership, rankBonusFromRankOne, sevenStar, pointsToReach, provisionalPointsToReach } = read(
  process.argv[3],
);
const file = (name) => new URL("../web/src/lib/strongest-team/" + name + ".json", import.meta.url);
const line = (obj) => JSON.stringify(obj);
const tiers = Object.entries(heroes).map(
  ([id, hero]) => line(id) + ":" + line({ stats: hero.stats, tags: hero.tags }),
);
const rows = rules
  .filter((rule) => rule.parts.some(([, hp, atk]) => hp || atk))
  .map(({ id, name, owners, partners, targets, parts, unique }) =>
    line({ id, name, owners, partners, targets, parts, unique }),
  );
writeFileSync(
  file("ratings"),
  '{"tiers":{\n' + tiers.join(",\n") + '\n},"rules":[\n' + rows.join(",\n") + "\n]}\n",
);
const inferred = Object.fromEntries(
  Object.entries(provisionalPointsToReach).map(([key, v]) => [key, v.points]),
);
writeFileSync(
  file("collectives"),
  JSON.stringify({ ownership, rankBonusFromRankOne, sevenStar, pointsToReach, inferred }, null, 2) + "\n",
);
