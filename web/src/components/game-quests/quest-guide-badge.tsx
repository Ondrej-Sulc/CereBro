import { Suspense, use } from "react";
import { BookOpen } from "lucide-react";
import styles from "./quest-catalog.module.css";

type BadgeProps = {
  quests: readonly { id: string }[];
  inline?: boolean;
  links?: Promise<ReadonlyMap<string, string>>;
};

// All groups share one lookup. Artwork and navigation can stream immediately.
export function QuestGuideBadge(props: BadgeProps) {
  return <Suspense fallback={null}><GuideCount {...props} /></Suspense>;
}

function GuideCount({ quests, links, inline }: BadgeProps) {
  if (!links) return null;
  const guided = use(links);
  const count = quests.filter(q => guided.has(q.id)).length;
  if (!count) return null;
  return <span className={inline ? styles.inlineGuide : styles.guideBadge}>
    <BookOpen size={14} aria-hidden="true" />
    {inline ? (quests.length === 1 ? "Fight guide" : `${count} with a guide`) : `${count} guided ${count === 1 ? "quest" : "quests"}`}
  </span>;
}
