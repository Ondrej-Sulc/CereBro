"use client";

import { memo, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { EffectFacts, ReviewedSummary } from "@/components/champions/effect-facts";
import { GuideChampionRail } from "./guide-champion-rail";
import { CounterIcon, CounterKey, type Counter } from "./counter-key";
import { EffectGlyph } from "@/components/effect-glyph";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Download, Search, ShieldCheck, Sparkles, Swords, UsersRound, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Guide, guideProps } from "@/lib/data/effect-guides";
import { effectAccent, guideChampionLabel, guideSearchKey } from "@/lib/effect-guide-ui";
import { forms, formSymbol, instantBolt, instantBurst, type Form } from "@/lib/effect-form-symbols";
import styles from "./guides.module.css";

type Props = ReturnType<typeof guideProps>;
type Entry = Guide["entries"][number];
type Highlight = Form | number | Counter;

function matchesCondition(condition: Entry["conditions"][number], highlight: Highlight) {
  if (typeof highlight === "object") return condition.source?.id === highlight.id;
  return typeof highlight === "number" ? condition.group === highlight : condition.form === highlight;
}

function matches(entry: Entry, highlight: Highlight) {
  return entry.conditions.some(c => matchesCondition(c, highlight));
}

function entryForms(entry: Entry) {
  return forms.filter(form => matches(entry, form));
}

function FormLabel({ form, guide }: { form: Form; guide: Guide }) {
  const { fill, ring } = formSymbol(form, guide.direction);
  return <span className={styles.formLabel}>
    {form === "Instant" ? (
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d={instantBurst} fill={fill}/>
        <path d={instantBolt} fill="#081321"/>
      </svg>
    ) : (
      <span className={styles.formIcon} data-ring={ring} style={{ backgroundColor: fill }}>
        <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} color="white" size={ring ? 14 : 16}/>
      </span>
    )}
    {form}
  </span>;
}
const href = (slug: string, search: string) => "/glossary/guides/" + slug + search;

const modeIcons = { Counters: ShieldCheck, Inflicts: Swords, Gains: Sparkles };

// Match the guide grid's two breakpoints. Keep the compact controls during SSR
// and only mount the persistent index and inspector when space allows.
const indexQuery = "(min-width: 960px)";
const inspectorQuery = "(min-width: 1344px)";

function subscribeLayout(notify: () => void) {
  const queries = [indexQuery, inspectorQuery].map(query => window.matchMedia?.(query));
  queries.forEach(query => query?.addEventListener("change", notify));
  return () => queries.forEach(query => query?.removeEventListener("change", notify));
}

function guideLayout() {
  if (window.matchMedia?.(inspectorQuery).matches) return "wide";
  return window.matchMedia?.(indexQuery).matches ? "split" : "compact";
}

const GuideIndex = memo(function GuideIndex({ index, slug, search }: Pick<Props, "index"> & { slug: string; search: string }) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLElement>(null);
  const q = guideSearchKey(query);
  const matches = index.filter(g => guideSearchKey(g.effect).includes(q) || g.search.includes(q));

  useEffect(() => {
    const nav = list.current;
    if (!nav) return;
    // Reveal the current guide without moving the poster or the page.
    const current = nav.querySelector<HTMLElement>("[aria-current]");
    if (q || !current) {
      nav.scrollTop = 0;
      return;
    }
    const reveal = () => {
      nav.scrollTop = current.offsetTop - (nav.clientHeight - current.offsetHeight) / 2;
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [q, slug]);

  return <div className={styles.menu}>
    <label className={styles.search}>
      <Search size={16}/>
      <input type="search" aria-label="Find a guide by effect or champion" placeholder="Effect or champion" value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <a className={styles.skip} href="#guide-poster">Skip to poster</a>
    <nav ref={list} aria-label="Effect guides">
      {matches.map(g => <Link prefetch={false} key={g.slug} href={href(g.slug, search)}
        aria-current={g.slug === slug ? "page" : undefined}
        onClick={event => { if (g.slug === slug) event.currentTarget.closest("details")?.removeAttribute("open"); }}>
        <EffectGlyph name={g.effect} iconUrl={g.iconUrl} color={effectAccent(g.effect)} variant="badge" size={28} />
        {g.effect}<span className={styles.count}>{g.count}</span>
      </Link>)}
      {!matches.length && <p>No matching guides.</p>}
    </nav>
  </div>;
});

function CompactPicker({ guide, index, search, children }: Pick<Props, "guide" | "index"> & { search: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (picker.current && !picker.current.contains(event.target as Node)) picker.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  return <details ref={picker} onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
    if (event.key === "Escape") {
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label={"Choose effect, " + guide.effect}>{children}</summary>
    {open && <GuideIndex index={index} slug={guide.slug} search={search}/>}
  </details>;
}

function GuidePicker({ guide, index, modes, highlight, expanded, search, children }: Pick<Props, "guide" | "index" | "modes"> & {
  highlight?: Highlight; expanded: boolean; search: string; children: ReactNode;
}) {
  const position = index.findIndex(g => g.slug === guide.slug);
  const previous = index[(position + index.length - 1) % index.length];
  const next = index[(position + 1) % index.length];
  // The poster places each portrait once. The links count distinct champions in each source list.
  const primary = guide.mechanics ? guide.entries.length : guide.entries.filter(e => guide.direction
    ? !e.conditions[0].needs.length
    : e.conditions.some(c => c.group < 3)).length;
  const secondary = guide.direction || guide.mechanics ? guide.entries.length - primary :
    guide.entries.filter(e => e.conditions.some(c => c.group >= 3)).length;
  const overlap = primary + secondary - guide.entries.length;
  const count = highlight !== undefined ? guide.entries.filter(e => matches(e, highlight)).length : 0;
  const accent = effectAccent(guide.effect);
  const glossary = "/glossary/" + guide.id + "?group=";
  // Instant is a guide annotation, not a glossary source form.
  const formFilter = typeof highlight === "string" && highlight !== "Instant" ? "&form=" + highlight.toUpperCase() : "";
  const destination = guide.mechanics ? "/glossary/" + guide.id : guide.direction
    ? glossary + "ABILITY&direction=" + guide.direction + formFilter
    : glossary + (primary ? "IMMUNITY" : "RESISTANCE");
  const identity = <>
    <span className={styles.emblem}>
      <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} color={accent} variant="badge" size={44} />
    </span>
    <span className={styles.identity}>
      <small>Guide {position + 1} of {index.length}</small>
      <strong>{guide.effect}{!expanded && <ChevronDown size={18} className={styles.caret}/>}</strong>
    </span>
  </>;
  return <div className={styles.picker}>
    <nav className={styles.modes} aria-label="Guide type">
      {(Object.keys(modeIcons) as (keyof typeof modeIcons)[]).map(label => {
        const Icon = modeIcons[label];
        return <Link key={label} prefetch={false} href={href(modes[label], search)}
          aria-current={modes[label] === guide.slug ? "page" : undefined}>
          <Icon size={16} aria-hidden/>{label}
        </Link>;
      })}
    </nav>
    <div className={styles.selector}>
      {expanded ? <div className={styles.current}>{identity}</div> :
        <CompactPicker guide={guide} index={index} search={search}>{identity}</CompactPicker>}
      <div className={styles.steps}>
        <Link prefetch={false} aria-label={"Previous effect, " + previous.effect} title={previous.effect} href={href(previous.slug, search)}><ChevronLeft size={20}/></Link>
        <Link prefetch={false} aria-label={"Next effect, " + next.effect} title={next.effect} href={href(next.slug, search)}><ChevronRight size={20}/></Link>
      </div>
    </div>
    <div className={styles.breakdown}>
      <div aria-live="polite">
        {highlight !== undefined ? <span><b>{count}</b> of {guide.entries.length} highlighted</span>
          : guide.mechanics ? <span><b>{primary}</b> champions</span> : guide.direction ? <>
          {primary > 0 && <span><b>{primary}</b> In kit</span>}
          {secondary > 0 && <span><b>{secondary}</b> Synergy</span>}
        </> : <>
          {primary > 0 && <Link prefetch={false} href={glossary + "IMMUNITY"}><b>{primary}</b> Immunity</Link>}
          {secondary > 0 && <Link prefetch={false} href={glossary + "RESISTANCE"}><b>{secondary}</b> Resistance</Link>}
        </>}
      </div>
      <Link prefetch={false} href={destination}>Glossary <ArrowUpRight size={15}/></Link>
    </div>
    {overlap > 0 && <p className={styles.overlap}>
      {overlap === 1 ? "One champion has both." : `${overlap} champions have both.`}
    </p>}
    {children}
    {expanded && <GuideIndex index={index} slug={guide.slug} search={search}/>}
  </div>;
}

function Face({ name, portraits }: { name: string; portraits: Props["portraits"] }) {
  // The same assets are used by the champion catalog. Alternative text sits alongside each face.
  // eslint-disable-next-line @next/next/no-img-element
  return <img width="40" height="40" alt="" loading="lazy" src={portraits[name]} className={styles.face} />;
}

// Combine triggers only within one ability, form, amount and teammate requirement.
function conditionGroups(entry: Entry) {
  const groups = new Map<string, { source: Entry["conditions"][number]; details: Set<string> }>();
  for (const source of entry.conditions) {
    const { group, form, amount, kind, needs, detail, source: ability } = source;
    const key = JSON.stringify([group, form, amount, kind, needs, ability?.id, ability?.direction]);
    const section = groups.get(key) ?? { source, details: new Set<string>() };
    const repeatsAmount = amount && amount !== "See kit" && detail.toLowerCase() === kind;
    // Never hide an extra trigger or a restriction just because it starts with "Requires".
    const repeatsTeam = needs.length && detail === "Requires " + needs.map(group => group.length === 1 ? group[0]
      : "one of " + group.slice(0, -1).join(", ") + " or " + group.at(-1)).join(" and ") + ".";
    const repeatsImmunity = group === 0 && kind === "immunity" && detail === "Innate immunity.";
    if (detail && !repeatsAmount && !repeatsTeam && !repeatsImmunity) section.details.add(detail);
    groups.set(key, section);
  }
  return [...groups.values()];
}

function Detail({ text }: { text: string }) {
  return <>{text.split(/\b(SP[123])\b/).map((part, i) =>
    i % 2 ? <strong key={i} className={styles.special}>{part}</strong> : <ReviewedSummary key={i} text={part} />
  )}</>;
}

function resistanceLabel(kind?: string) {
  switch (kind) {
    case "damage": return "damage reduction";
    case "potency": return "potency reduction";
    case "potency and duration": return "potency and duration reduction";
    default: return kind || "Resistance";
  }
}

function sourceHref(champion: string, id: number, group: string, direction?: string) {
  const query = "?group=" + group + "&q=" + encodeURIComponent(champion) + "&exact=1";
  return "/glossary/" + id + query + (direction ? "&direction=" + direction : "");
}

function ChampionDetails({ entry, guide, titles, portraits, inline, entries, onChoose, highlight }: Pick<Props, "guide" | "titles" | "portraits"> & {
  entry: Entry; inline?: boolean; entries: Entry[]; onChoose: (choice: Entry) => void; highlight?: Highlight;
}) {
  const sections = conditionGroups(entry);
  // A single portrait can answer more than one filter. Lead with the selected counter.
  if (guide.mechanics && highlight !== undefined) {
    sections.sort((a, b) => Number(matchesCondition(b.source, highlight)) - Number(matchesCondition(a.source, highlight)));
  }
  const first = sections[0].source;
  // Immunities and resistances have separate source lists, even for the same champion.
  const sourceDirection = first.source?.direction ?? guide.direction;
  const multipleAbilities = entry.conditions.some(({ source }) =>
    source?.id !== first.source?.id || source?.direction !== first.source?.direction);
  const sourceGroups = sourceDirection ? ["ABILITY"] :
    Array.from(new Set(entry.conditions.map(c => c.group < 3 ? "IMMUNITY" : "RESISTANCE")));
  const tint = effectAccent(guide.effect);
  const Title = inline ? "h2" : DialogTitle;
  return <div className={styles.reader}>
    <GuideChampionRail guide={guide} entries={entries} entry={entry} onChoose={onChoose} />
    <div className={styles.article}>
      <header className={styles.hero}>
        <div className={styles.portrait} key={entry.name}><Face name={entry.name} portraits={portraits}/></div>
        <div>
          <div className={styles.context}>
            <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} color={tint} size={20} />
            {guide.effect}{(guide.direction || guide.mechanics) && <span> · {titles[first.group]}</span>}
          </div>
          <Title className={styles.title} aria-live="polite" aria-atomic="true">{guideChampionLabel(entry.name)}</Title>
        </div>
        {!inline && <DialogClose aria-label="Close champion details" className={styles.close}><X size={20}/></DialogClose>}
      </header>
      <div className={styles.sources} key={entry.name} tabIndex={0} role="region" aria-label={"Conditions for " + guideChampionLabel(entry.name)}>
        {sections.map(({ source, details }, i) => {
          const { group, needs, amount, kind, form, source: ability } = source;
          const symbol = forms.find(f => f === form);
          const label = guide.direction ? form || kind || "Form unspecified" : ability?.name ?? titles[group];
          const extra = ability && needs.length > 0 && !first.needs.length && ability.id === first.source?.id;
          return <section key={i}>
            <h3>
              {ability && <CounterIcon guide={guide} id={ability.id}/>}
              {multipleAbilities && ability
                ? <Link prefetch={false} href={sourceHref(entry.name, ability.id, "ABILITY", ability.direction)}>
                    {ability.name} <ArrowUpRight size={15} aria-hidden />
                  </Link>
                : symbol ? <FormLabel guide={guide} form={symbol}/> : label}
              {extra && <small>Optional synergy</small>}
              {guide.direction && !form && kind && <small>Form unspecified</small>}
              {amount === "See kit" && <small>{amount}</small>}
              {guide.direction && details.size > 1 && <small>{details.size} triggers</small>}
            </h3>
            {amount && amount !== "See kit" && <EffectFacts facts={[{ value: amount, label: resistanceLabel(kind) }]} />}
            {!!details.size && <ul>{[...details].map(text => <li key={text}><Detail text={text}/></li>)}</ul>}
            {needs.map((team, j) => <div key={j} className={styles.team}>
              <strong><UsersRound size={15}/>{j > 0 && "+ "}{team.length === 1 ? "Required teammate" : "Choose one"}</strong>
              <div>{team.map(name => <span key={name}><Face name={name} portraits={portraits}/>{guideChampionLabel(name)}</span>)}</div>
            </div>)}
          </section>;
        })}
      </div>
      {!multipleAbilities && <div className={styles.sourceLinks}>
        {sourceGroups.map(group => <Link key={group} prefetch={false}
          href={sourceHref(entry.name, first.source?.id ?? guide.id, group, sourceDirection)}>
          {sourceGroups.length === 1 ? "Sources and rarities" :
            group === "IMMUNITY" ? "Immunity sources" : "Resistance sources"}
          <ArrowUpRight size={17} aria-hidden />
        </Link>)}
      </div>}
    </div>
  </div>;
}

export function EffectGuide({ guide, index, portraits, titles, date, modes, librarySearch, libraryOrigin = guide.slug }: Props & {
  librarySearch?: string; libraryOrigin?: string;
}) {
  const ability = Boolean(guide.direction);
  const action = guide.direction === "GAIN" ? "gain" : "inflict";
  const layout = useSyncExternalStore(subscribeLayout, guideLayout, () => "compact");
  const inline = layout === "wide";
  const [selection, setSelection] = useState<{ entry: Entry; dialog: boolean }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState(false);
  const [highlight, setHighlight] = useState<Highlight>();
  const related = guide.mechanics?.related;
  const search = librarySearch ? `${librarySearch}&from=${libraryOrigin}` : "";
  const available = ability ? forms.filter(f => guide.entries.some(e => entryForms(e).includes(f))) : [];
  const uniformForm = available.length === 1 && guide.entries.every(e => entryForms(e).includes(available[0]));
  const hasTeams = guide.entries.some(e => e.conditions.some(c => c.needs.length));
  const hasRequiredGroups = guide.entries.some(e => e.conditions.some(c => c.needs.length > 1));
  const image = "/effect-guides/" + guide.slug + ".webp";
  const tint = { "--tint": effectAccent(guide.effect) } as CSSProperties;
  const highlighted = highlight === undefined ? guide.entries : guide.entries.filter(e => matches(e, highlight));
  const active = selection?.entry ?? highlighted[0] ?? guide.entries[0];
  const choices = highlighted.includes(active) ? highlighted : guide.entries;
  function toggle(value: Highlight) {
    const selected = typeof highlight === "object" && typeof value === "object" ? highlight.id === value.id : highlight === value;
    const next = selected ? undefined : value;
    setHighlight(next);
    if (next !== undefined && !matches(active, next)) setSelection(undefined);
  }
  const reader = <ChampionDetails inline={inline} entry={active} guide={guide} titles={titles} portraits={portraits}
    entries={choices} highlight={highlight} onChoose={entry => setSelection({ entry, dialog: !inline })} />;

  return <div className={styles.page} style={tint}>
    <div className={styles.navigator}>
      <div className={styles.top}>
        <Link href={librarySearch ? `/effect-guides${librarySearch}#guide-${libraryOrigin}` : "/effect-guides"}
          prefetch={false} aria-label="Back to effect guides" title="Back to effect guides"><ArrowLeft size={20}/></Link>
        <h1>Effect guides</h1>
        <a href={image} download={"CereBro-" + guide.slug + ".webp"}><Download size={16}/> Save infographic</a>
      </div>
      <GuidePicker guide={guide} index={index} modes={modes} highlight={highlight} expanded={layout !== "compact"}
        search={search}>
        {guide.mechanics && <div className={`${styles.filters} ${styles.mechanics}`} role="group" aria-label="Highlight champions by counter type">
          {titles.map((title, group) => <button key={title} aria-pressed={highlight === group} onClick={() => toggle(group)}>
            {title}<span>{guide.entries.filter(e => matches(e, group)).length}</span>
          </button>)}
        </div>}
        {uniformForm ? <div className={styles.filters}><FormLabel guide={guide} form={available[0]}/></div> :
          !!available.length && <div className={styles.filters} role="group" aria-label="Highlight champions by effect form">
            {available.map(form => <button key={form} aria-pressed={highlight === form} onClick={() => toggle(form)}>
              <FormLabel guide={guide} form={form}/>
            </button>)}
          </div>}
      </GuidePicker>
    </div>
    <div className={styles.content} id="guide-poster" tabIndex={-1}>
      <div className={styles.instructions}>
        {guide.mechanics ? <CounterKey guide={guide} active={typeof highlight === "object" ? highlight : undefined} onSelect={toggle}/> :
        <p>Select a portrait for details.{hasTeams && (!hasRequiredGroups ? " Small portraits show teammate options."
          : <> Pick one teammate per group. <b>+</b> joins required groups.</>)}</p>}
        <button aria-pressed={zoom} aria-label="Zoom poster" onClick={() => setZoom(!zoom)}>
          {zoom ? <ZoomOut size={18}/> : <ZoomIn size={18}/>}
        </button>
      </div>
      <div className={styles.viewport}>
        <figure className={styles.poster} data-zoom={zoom}>
          {/* Keep the original aspect ratio and full resolution for the portrait targets and download. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} width="1080" height="1920" alt={ability ? `Champions who ${action} ${guide.effect}` : guide.effect + " counters"} />
          {guide.entries.map(entry => {
            const [x,y,w,h] = entry.rect;
            const labels = guide.mechanics ? [...new Set(entry.conditions.map(c => c.source!.name))]
              : ability ? entryForms(entry) : [];
            const name = guideChampionLabel(entry.name);
            return <button key={entry.name} aria-label={[...new Set([name, titles[entry.conditions[0].group], ...labels])].join(" · ")}
              data-dim={highlight === undefined ? undefined : !matches(entry, highlight)}
              aria-current={inline && entry === active ? "true" : undefined}
              aria-controls={inline ? "guide-champion" : undefined} aria-haspopup={inline ? undefined : "dialog"}
              title={[name, ...labels].join(" · ")}
              onClick={event => {
                trigger.current = event.currentTarget;
                setSelection({ entry, dialog: !inline });
              }}
              style={{ left: x / 10.8 + "%", top: y / 19.2 + "%", width: w / 10.8 + "%", height: h / 19.2 + "%" }}/>;
          })}
        </figure>
      </div>
      {ability && <p>A white ring marks a {guide.direction === "GAIN" ? "buff" : "debuff"}. A solid circle marks a passive. {available.includes("Instant") && "Gold sparks mark instant effects. "}Unmarked champions have no confirmed form.</p>}
      {guide.mechanics && <p>Select a portrait for conditions. A gold ring marks a counter that needs a synergy.
        {hasRequiredGroups ? <> Pick one teammate per group. <b>+</b> joins required groups.</> : " Small portraits show teammate options."}</p>}
      {related && <p className={styles.related}>{related.detail}{" "}
        <Link prefetch={false} href={href(related.slug, search)}>{related.label} <ArrowUpRight size={14} aria-hidden/></Link>
      </p>}
      <p>Guide updated {date}. {ability
        ? "Based on recorded abilities. Champions with the effect in their own kit appear once. Check the glossary for rarities and additional synergies."
        : guide.mechanics?.note ?? "Resistance reduces an effect and may still let it apply."}</p>
      {guide.mechanics && <p className={styles.related}>
        <Link prefetch={false} href={"/glossary?category=" + encodeURIComponent(guide.mechanics.category) + "#effects-results"}>
          See effects that counter {guide.effect} <ArrowUpRight size={14} aria-hidden/>
        </Link>
      </p>}
    </div>
    {inline ? <aside className={styles.inspector} id="guide-champion" aria-label="Champion details">
      <div className={styles.caption}><UsersRound size={18}/> Champions
        <span>{choices.indexOf(active) + 1} of {choices.length}</span>
      </div>
      <div className={styles.panel}>{reader}</div>
    </aside> : <Dialog open={!!selection?.dialog} onOpenChange={open => { if (!open) setSelection(undefined); }}>
      {selection?.dialog && <DialogContent aria-describedby={undefined} className={styles.dialog} style={tint}
        onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
        {reader}
      </DialogContent>}
    </Dialog>}
  </div>;
}
