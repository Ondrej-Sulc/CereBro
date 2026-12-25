import Image from "next/image";
import { ChevronDown } from "lucide-react";
import { getGroupArtwork } from "@cerebro/core/data/game-quests/artwork";
import { getGroupMenuArtwork } from "@cerebro/core/data/game-quests/menu-art";
import type { QuestSummary } from "@cerebro/core/domain/game-quests";
import { questDifficulty, storyChapters } from "@cerebro/core/domain/game-quests/browse";
import { displayName } from "@/lib/explorer-planning/route-title";
import type { QuestPortrait } from "@/lib/game-quests/presentation";
import { QuestGuideBadge } from "./quest-guide-badge";
import { questCardBosses } from "./quest-card-bosses";
import { QuestCollection, type QuestSection } from "./quest-collection";
import styles from "./quest-collection.module.css";

type Props = {
  quests: QuestSummary[];
  label: string;
  href: string;
  actId?: string;
  guideLinks: Promise<ReadonlyMap<string, string>>;
  portraits: Promise<Record<string, QuestPortrait>>;
};

// Project only the row data. The map catalog and guide definitions stay on the server.
async function sections({ quests, actId, guideLinks, portraits }: Props, chapters: ReturnType<typeof storyChapters>): Promise<QuestSection[]> {
  const [images, links] = await Promise.all([portraits, guideLinks]);
  const groups = chapters.length ? chapters : [{ index: undefined, label: "", quests }];
  return groups.map(group => ({
    chapterNumber: group.index,
    label: displayName(group.label),
    rows: group.quests.map(q => {
      const chapter = q.hierarchy[0]?.chapterName ?? "";
      const act = !group.index && chapter.match(/^ACT \d+/i)?.[0];
      const number = actId ? `${q.actIndex}.${q.chapterIndex}.${q.questIndex}` : act && displayName(act);
      const bosses = questCardBosses(q, images);
      return {
        id: q.id,
        title: [number, displayName(q.name), questDifficulty(q)].filter(Boolean).join(" · "),
        guide: links.get(q.id),
        bosses: bosses.map(b => ({ name: displayName(b.name), rarity: b.rarity, src: b.src })),
      };
    }),
  }));
}

export function QuestArtworkCard(props: Props) {
  const { quests, label, href, actId, guideLinks } = props;
  const chapters = actId || quests.length > 6
    ? storyChapters(quests, actId ?? quests[0]?.hierarchy[0]?.actId ?? "")
    : [];
  const art = getGroupMenuArtwork(quests, actId ? { kind: "act", id: actId } : undefined) ?? getGroupArtwork(quests);
  return (
    <QuestCollection href={href} label={label} sections={sections(props, chapters)}>
      {art && <span className={styles.art}>
        <Image src={art.url} alt="" fill sizes="(max-width: 700px) 57vw, 320px" />
      </span>}
      <span className={styles.copy}>
        <strong>{displayName(label)}</strong>
        <span className={styles.meta}>
          <span>
            {chapters.length > 0 && `${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} · `}
            {quests.length} {quests.length === 1 ? "quest" : "quests"}
          </span>
          <QuestGuideBadge quests={quests} links={guideLinks} inline />
        </span>
      </span>
      <span className={styles.toggle}><ChevronDown size={18} aria-hidden="true" /></span>
    </QuestCollection>
  );
}
