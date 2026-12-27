// Input from export-team-ratings.py. The independent Collectives export is optional.
import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { heroes, rules, sourceHash } = read(process.argv[2]);
if (!/^[a-f0-9]{64}$/.test(sourceHash) || !rules.length)
  throw Error("Run export-team-ratings.py against matching game and catalog data first");
const file = new URL("../src/data/team-ratings/ratings.json", import.meta.url);
const previous = read(file);
// Reviewed unascended rating splits, used only until captured components are available.
const extra = read(new URL("./team-rating-supplements.json", import.meta.url));
for (const [tier, ranks] of Object.entries(extra)) {
  if (!heroes[tier]) throw Error("Review unlisted supplement " + tier);
  for (const [rank, [base, healthShare, level]] of Object.entries(ranks)) {
    const hp = Math.round(base * healthShare);
    heroes[tier].stats[rank] ??= [hp, base - hp, level];
  }
}
const line = (obj) => JSON.stringify(obj);
const ids = [...new Set([...Object.keys(previous.tiers), ...Object.keys(heroes)])];
const tiers = ids.filter(id => heroes[id]).map(id => {
  const { stats, tags } = heroes[id];
  const missing = Array.from({ length: Number(id.at(-1)) - 1 }, (_, i) => i + 1)
    .filter(rank => !stats[rank]);
  if (missing.length) console.warn(id, "missing components at ranks", missing.join(", "));
  return line(id) + ":" + line({ stats, tags });
});
const rows = rules
  .filter((rule) => rule.parts.some(([, hp, atk]) => hp || atk))
  .map(({ id, name, owners, partners, targets, parts, unique }) =>
    line({ id, name, owners, partners, targets, parts, unique }),
  );
const output = '{"sourceHash":' + line(sourceHash) + ',"tiers":{\n' + tiers.join(",\n") +
  '\n},"rules":[\n' + rows.join(",\n") + "\n]}\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== output)
    throw Error("Strongest Team differs from the game export. Regenerate and review the diff.");
} else {
  writeFileSync(file, output);
  if (process.argv[3]) {
    const { ownership, rankBonusFromRankOne, sevenStar, pointsToReach, provisionalPointsToReach } = read(process.argv[3]);
    const inferred = Object.fromEntries(Object.entries(provisionalPointsToReach).map(([key, v]) => [key, v.points]));
    writeFileSync(new URL("../web/src/lib/strongest-team/collectives.json", import.meta.url),
      JSON.stringify({ ownership, rankBonusFromRankOne, sevenStar, pointsToReach, inferred }, null, 2) + "\n");
  }
}
