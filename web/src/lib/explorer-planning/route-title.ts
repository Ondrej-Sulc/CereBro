import type { QuestSummary } from "@cerebro/core/domain/game-quests";
import { questDifficulty } from "../../../../src/domain/game-quests/browse";

export function displayName(value: string) {
  const text = value.trim();
  if (text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/[a-z]+(?:'[a-z]+)?/g, (word, index: number) => {
    const beginsTitle = index === 0 || text.slice(0, index).endsWith(" - ");
    if (!beginsTitle && ["the", "of", "to", "and"].includes(word)) return word;
    return word[0].toUpperCase() + word.slice(1);
  });
}

/** Both the open map and My Plans have the selected summary. No sibling map
 * lookup is needed to distinguish repeated rounds and difficulty names. */
export function questSourceLabels(quest: QuestSummary) {
  const difficulty = (quest.difficulty || quest.minProgressionRank != null) ? questDifficulty(quest) : "";
  if (quest.section !== "Special") {
    const number = `${quest.actIndex}.${quest.chapterIndex}.${quest.questIndex}`;
    return {
      name: quest.name,
      variant: [number, difficulty].filter(Boolean).join(" · "),
      title: [number, quest.name, difficulty].filter(Boolean).join(" · "),
    };
  }
  const entry = quest.hierarchy[0];
  const collection = displayName(entry?.actName || quest.containerSetName);
  const chapter = displayName(entry?.chapterName ?? "");
  const name = displayName(quest.name);
  const parts = [collection];
  if (chapter && chapter !== "-" && !/^\d+ Stars$/i.test(chapter) && chapter !== collection && chapter !== name) {
    parts.push(chapter);
  }
  if (name && name !== collection && !collection.endsWith(` - ${name}`)) parts.push(name);
  const variant = displayName(difficulty);
  if (variant && !parts.includes(variant)) parts.push(variant);
  return { name: collection, variant: parts.slice(1).join(" · "), title: parts.join(" · ") };
}

export function questSourceTitle(quest: QuestSummary): string {
  return questSourceLabels(quest).title;
}

export function towerSourceLabels(name: string, blockNumber: number) {
  const tower = displayName(name);
  const variant = `Block ${blockNumber}`;
  return { name: tower, variant, title: `${tower} · ${variant}` };
}

export function towerSourceTitle(name: string, blockNumber: number): string {
  return towerSourceLabels(name, blockNumber).title;
}
