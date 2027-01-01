"use client";

import { memo, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpDown, BookOpenText, ChevronDown, LayoutGrid, Search, ShieldCheck, Sparkles, Swords, X } from "lucide-react";
import { EffectGlyph } from "@/components/effect-glyph";
import type { guideLibrary } from "@/lib/data/effect-guides";
import { effectAccent, guideChampionLabel, guideSearch, guideSearchKey as normalize, guideTypes, readGuideFilters, type GuideParams } from "@/lib/effect-guide-ui";
import styles from "./library.module.css";

type Library = ReturnType<typeof guideLibrary>;
type Card = Library["cards"][number];
const modes = {
  all: { label: "All", icon: LayoutGrid },
  counters: { label: "Counters", icon: ShieldCheck },
  inflicts: { label: "Inflicts", icon: Swords },
  gains: { label: "Gains", icon: Sparkles },
};

function findGuides(cards: Card[], query: string) {
  const q = normalize(query);
  const effects: Card[] = [];
  const characters: { card: Card; name: string }[] = [];
  for (const card of cards) {
    if (!q || normalize(card.effect).includes(q)) {
      effects.push(card);
    } else {
      const name = card.champions.find(n => normalize(n) === q) ?? card.champions.find(n => normalize(n).includes(q));
      if (name) characters.push({ card, name });
    }
  }
  if (q) effects.sort((a, b) => Number(normalize(b.effect).startsWith(q)) - Number(normalize(a.effect).startsWith(q)));
  return { effects, characters };
}

const GuideCard = memo(function GuideCard({ card, portraits, match, context }: {
  card: Card; portraits: Library["portraits"]; match?: string; context: string;
}) {
  const { effect, slug, iconUrl, type, champions } = card;
  const { label, icon: Icon } = modes[type];
  const faces = match ? [match, ...champions.filter(n => n !== match)] : champions;
  return (
    <li>
      <Link id={`guide-${slug}`} href={`/glossary/guides/${slug}${context}`} prefetch={false} className={styles.card} data-type={type}>
        <span className={styles.art} aria-hidden="true">
          {faces.slice(0, 2).map(name => (
            <Image key={name} src={portraits[name]} title={guideChampionLabel(name)} alt="" width={128} height={128} />
          ))}
        </span>
        <span className={styles.kind}>
          <EffectGlyph name={effect} iconUrl={iconUrl} variant="badge" color={effectAccent(effect)} size={40} />
          <Icon size={16} aria-hidden />{label}
        </span>
        <h2>{effect}</h2>
        <span className={styles.count}>
          {champions.length} {champions.length === 1 ? "champion" : "champions"}
          <ArrowRight size={16} aria-hidden />
        </span>
        {match && <span className={styles.match}>{guideChampionLabel(match)}</span>}
      </Link>
    </li>
  );
});

export function GuideLibrary({ cards, portraits, initial }: Library & { initial: GuideParams }) {
  const search = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState(() => readGuideFilters(initial));
  const { query, mode, sort } = filters;
  const context = guideSearch(filters);
  // Back can restore a cached page whose first render predates a live search.
  useEffect(() => {
    const restore = () => setFilters(readGuideFilters(Object.fromEntries(new URLSearchParams(location.search))));
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function update(patch: Partial<typeof filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    window.history.replaceState(null, "", "/effect-guides" + guideSearch(next));
    // The filter bar stays accessible even near the last card.
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
  }
  const filtered = cards.filter(card => mode === "all" || card.type === mode);
  if (sort === "name") filtered.sort((a, b) => a.effect.localeCompare(b.effect, "en"));
  const { effects, characters } = findGuides(filtered, query);
  const total = effects.length + characters.length;
  function clearSearch(resetType = false) {
    update({ query: "", mode: resetType ? "all" : mode });
    search.current?.focus();
  }
  return (
    <>
      <div className={styles.controls}>
        <div className={styles.search}>
          <Search size={20} aria-hidden />
          <input ref={search} type="search" aria-label="Search by effect or champion" placeholder="Search by effect or champion"
            value={query} maxLength={100} onChange={event => update({ query: event.target.value })} />
          {query && <button type="button" aria-label="Clear search" onClick={() => clearSearch()}><X size={18} aria-hidden /></button>}
        </div>
        {/* A tap before hydration can still open the filtered library. */}
        <form action="/effect-guides">
          {query && <input type="hidden" name="q" value={query} />}
          <div role="group" aria-label="Guide type" className={styles.filters}>
            {guideTypes.map(type => {
              const { label, icon: Icon } = modes[type];
              return <button key={type} type="submit" name={type === "all" ? undefined : "type"} value={type}
                data-type={type} aria-pressed={type === mode} onClick={event => {
                  event.preventDefault();
                  update({ mode: type });
                }}>
                <Icon size={17} aria-hidden />{label}
              </button>;
            })}
          </div>
          {sort === "name" && <input type="hidden" name="sort" value={sort} />}
        </form>
      </div>
      <div className={total ? styles.summary : styles.empty}>
        <p role="status">{total ? `${total} ${total === 1 ? "guide" : "guides"}` : "No matching guides"}</p>
        {total === 0 && <p>Try another effect or champion, or look up the definition in the glossary.</p>}
        {(mode !== "all" || query) && <button type="button" onClick={() => clearSearch(true)}>
          Clear filters
        </button>}
        {total === 0 && query.trim() && <Link prefetch={false} href={`/glossary?${new URLSearchParams({ q: query.trim() })}#effects-results`}>
          <BookOpenText size={17} aria-hidden />Search the glossary
        </Link>}
        {total > 0 && <label className={styles.order}>
          <ArrowUpDown size={16} aria-hidden />
          <select aria-label="Sort guides" value={sort} onChange={event => update({ sort: event.target.value === "name" ? "name" : "count" })}>
            <option value="count">Most champions</option>
            <option value="name">A–Z</option>
          </select>
          <ChevronDown size={15} aria-hidden />
        </label>}
      </div>
      {effects.length > 0 && <ul className={styles.grid} aria-label="Effect guides">
        {effects.map(card => <GuideCard key={card.slug} card={card} portraits={portraits} context={context} />)}
      </ul>}
      {characters.length > 0 && <>
        {effects.length > 0 && <h2 className={styles.subheading}>Matching champions</h2>}
        <ul className={styles.grid} aria-label="Matching champions">
          {characters.map(({ card, name }) => <GuideCard key={card.slug} card={card} portraits={portraits} context={context} match={name} />)}
        </ul>
      </>}
    </>
  );
}
