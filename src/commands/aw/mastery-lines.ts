import { MASTERIES } from "../../data/war-planning/mastery-catalog";
import { readMasteryRequirements } from "../../data/war-planning/mastery-rules";

const catalog = new Map(MASTERIES.map(node => [node.id, node]));
const labels = [
  ["required", "🔒 **Required**"],
  ["disabled", "🚫 **Disabled**"],
  ["recommended", "💡 **Recommended**"],
] as const;

// Only planner rules are public. Never load a player's presets to build a Discord message.
export function masteryLines(input: unknown): string {
  if (input == null) return "";
  const rules = readMasteryRequirements(input);
  let text = "";
  for (const [mode, label] of labels) {
    const names = rules.filter(rule => rule.mode === mode).map(({ id, rank }) => {
      const { name, maxRank } = catalog.get(id)!;
      if (mode === "disabled") return name;
      return name + " " + rank + (rank === maxRank ? "/" + maxRank : "+");
    });
    // Mobile Discord folds plain continuation lines into the parent fight.
    // A nested list keeps each instruction on its own row, even after a prefight.
    if (names.length) text += "\n  - " + label + " · " + names.join(", ");
  }
  return text;
}
