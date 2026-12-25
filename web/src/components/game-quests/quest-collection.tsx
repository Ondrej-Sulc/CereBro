"use client";

import { Suspense, use, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, UserRound } from "lucide-react";
import styles from "./quest-collection.module.css";

type Row = {
  id: string;
  title: string;
  guide?: string;
  bosses: { name: string; rarity: number; src: string | null }[];
};
export type QuestSection = { chapterNumber?: number; label: string; rows: Row[] };

function QuestRow({ row }: { row: Row }) {
  const { bosses, title, guide } = row;
  const bossNames = bosses.map(b => `${b.rarity}★ ${b.name}`).join(", ");
  return (
    <div className={styles.row}>
      <Link prefetch={false} href={`/quests/${encodeURIComponent(row.id)}`} className={styles.map}>
        <span className={styles.faces} data-multiple={bosses.length > 1} aria-hidden="true">
          {bosses.map((boss, i) => <span className={styles.face} key={i}>
            {boss.src ? <Image src={boss.src} alt="" width={48} height={48} /> : <UserRound size={20} />}
          </span>)}
        </span>
        <span className={styles.text}>
          <strong>{title}</strong>
          <span className={styles.boss} title={bossNames}>
            {bosses.length > 1
              ? <>{bosses.length} bosses<span className="sr-only">, {bossNames}</span></>
              : bossNames || "Boss information unavailable"}
          </span>
        </span>
        {!guide && <ChevronRight className={styles.arrow} size={18} aria-hidden="true" />}
      </Link>
      {guide && <Link prefetch={false} href={guide} className={styles.guide} aria-label={`Open fight guide for ${title}`}>
        <BookOpen size={15} aria-hidden="true" /> Guide
      </Link>}
    </div>
  );
}

function QuestRows({ sections }: { sections: Promise<QuestSection[]> }) {
  const groups = use(sections);
  return groups.map(({ chapterNumber, label, rows }) => {
    const content = rows.map(row => <QuestRow key={row.id} row={row} />);
    return chapterNumber !== undefined ? (
      <details className={styles.chapter} key={chapterNumber} open={groups.length === 1}>
        <summary>
          <span className={styles.chapterTitle}>
            <span className={styles.chapterNumber}>Chapter {chapterNumber}</span>
            {label}
          </span>
          <span className={styles.chapterCount}>{rows.length} {rows.length === 1 ? "quest" : "quests"}</span>
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className={styles.chapterRows}>{content}</div>
      </details>
    ) : <div key="quests">{content}</div>;
  });
}

export function QuestCollection({ label, href, sections, children }: {
  label: string;
  href: string;
  sections: Promise<QuestSection[]>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.collection} name="quest-collections" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className={styles.summary}>{children}</summary>
      {open && <Suspense fallback={<p className={styles.loading} role="status">Loading quests…</p>}>
        <QuestRows sections={sections} />
      </Suspense>}
      <Link prefetch={false} className={styles.overview} href={href} aria-label={`${label} overview`}>
        View overview <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </details>
  );
}
