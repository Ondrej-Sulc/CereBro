"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { EffectGlyph } from "@/components/effect-glyph";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Download, Search, UsersRound, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Guide, guideProps } from "@/lib/data/effect-guides";
import { forms, formSymbol, instantBolt, instantBurst, type Form } from "@/lib/effect-form-symbols";
import styles from "./guides.module.css";

type Props = ReturnType<typeof guideProps>;
type Entry = Guide["entries"][number];
function entryForms(entry: Entry) {
  return forms.filter(form => entry.conditions.some(c => c.form === form));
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
const href = (slug: string) => "/glossary/guides/" + slug;

function effectAccent(effect: string) {
  if (/Bleed|Rupture|Armor|Crush/.test(effect)) return "#ff786e";
  if (/Poison|Regeneration|Wither|Heal Block|Energize|Indestructible/.test(effect)) return "#75df95";
  if (/Incinerate|Flame|Stun|Fury|Power Burn|Precision|Cruelty|Aptitude/.test(effect)) return "#ffb453";
  if (/Nullify|Stagger|Buff|Fate Seal|Neutralize|Degen|Power Gain|Prowess/.test(effect)) return "#c297ff";
  return "#70cfff";
}

function GuidePicker({ guide, index }: Pick<Props, "guide" | "index">) {
  const [query, setQuery] = useState("");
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
  const q = query.trim().toLowerCase();
  const matches = index.filter(g => g.effect.toLowerCase().includes(q) || g.search.includes(q));
  const position = index.findIndex(g => g.slug === guide.slug);
  const previous = index[(position + index.length - 1) % index.length];
  const next = index[(position + 1) % index.length];
  const primary = guide.entries.filter(e => guide.direction ? !e.conditions[0].needs.length : e.conditions[0].group < 3).length;
  const secondary = guide.entries.length - primary;
  const accent = effectAccent(guide.effect);
  return <div className={styles.picker} style={{ "--tint": accent } as CSSProperties}>
    <Link prefetch={false} aria-label={"Previous effect, " + previous.effect} title={previous.effect} href={href(previous.slug)}><ChevronLeft size={20}/></Link>
    <details ref={picker} onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }}>
      <summary aria-label={"Choose effect, " + guide.effect}>
        <span className={styles.emblem}>
          <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} color={accent} variant="badge" size={44} />
        </span>
        <span className={styles.identity}>
          <small>Guide {position + 1} of {index.length}</small>
          <strong>{guide.effect}</strong>
        </span>
        <ChevronDown size={17} className={styles.caret}/>
      </summary>
      {open && <div className={styles.menu}>
        <label className={styles.search}>
          <Search size={16}/>
          <input type="search" aria-label="Find a guide by effect or champion" placeholder="Effect or champion" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <nav aria-label="Effect guides">
          {matches.map(g => <Link prefetch={false} key={g.slug} href={href(g.slug)}
            aria-current={g.slug === guide.slug ? "page" : undefined}
            onClick={event => { if (g.slug === guide.slug) event.currentTarget.closest("details")?.removeAttribute("open"); }}>
            <EffectGlyph name={g.effect} iconUrl={g.iconUrl} color={effectAccent(g.effect)} variant="badge" size={28} />
            {g.effect}<span className={styles.count}>{g.count}</span>
          </Link>)}
          {!matches.length && <p>No matching guides.</p>}
        </nav>
      </div>}
    </details>
    <Link prefetch={false} aria-label={"Next effect, " + next.effect} title={next.effect} href={href(next.slug)}><ChevronRight size={20}/></Link>
    <div className={styles.breakdown}>
      {primary > 0 && <span><b>{primary}</b> {guide.direction ? "In kit" : "Immunity"}</span>}
      {secondary > 0 && <span><b>{secondary}</b> {guide.direction ? "Synergy" : "Resistance"}</span>}
      <Link href={"/glossary/" + guide.id}>Glossary <ArrowUpRight size={14}/></Link>
    </div>
  </div>;
}

function Face({ name, portraits }: { name: string; portraits: Props["portraits"] }) {
  // The same assets are used by the champion catalog. Alternative text sits alongside each face.
  // eslint-disable-next-line @next/next/no-img-element
  return <img width="40" height="40" alt="" loading="lazy" src={portraits[name]} className={styles.face} />;
}

// A source can have several triggers. Combine them only when their form,
// amount and complete teammate requirements agree.
function conditionGroups(entry: Entry) {
  const groups = new Map<string, { source: Entry["conditions"][number]; details: Set<string> }>();
  for (const source of entry.conditions) {
    const { group, form, amount, kind, needs, detail } = source;
    const key = JSON.stringify([group, form, amount, kind, needs]);
    const section = groups.get(key) ?? { source, details: new Set<string>() };
    const repeatsAmount = amount && amount !== "See kit" && detail.toLowerCase() === kind;
    if (detail && !repeatsAmount && !(needs.length && detail.startsWith("Requires "))) section.details.add(detail);
    groups.set(key, section);
  }
  return [...groups.values()];
}

function Detail({ text }: { text: string }) {
  return <>{text.split(/\b(SP[123])\b/).map((part, i) =>
    i % 2 ? <strong key={i} className={styles.special}>{part}</strong> : part
  )}</>;
}

function ChampionDetails({ entry, guide, titles, portraits }: Pick<Props, "guide" | "titles" | "portraits"> & { entry: Entry }) {
  const sections = conditionGroups(entry);
  const first = entry.conditions[0];
  const group = guide.direction ? "ABILITY" : first.group < 3 ? "IMMUNITY" : "RESISTANCE";
  const tint = effectAccent(guide.effect);
  return <DialogContent aria-describedby={undefined} className={styles.dialog} style={{ "--tint": tint } as CSSProperties}>
    <header className={styles.hero}>
      <Face name={entry.name} portraits={portraits}/>
      <div>
        <div className={styles.context}>
          <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} color={tint} size={20} />
          {guide.effect}{guide.direction && <span> · {titles[first.group]}</span>}
        </div>
        <DialogTitle className={styles.title}>{entry.name}</DialogTitle>
      </div>
      <DialogClose aria-label="Close champion details" className={styles.close}><X size={20}/></DialogClose>
    </header>
    <div className={styles.sources}>
      {sections.map(({ source, details }, i) => {
        const { group, needs, amount, kind, form } = source;
        const symbol = forms.find(f => f === form);
        const label = guide.direction ? form || "Form unspecified" : titles[group];
        return <section key={i}>
          <h3>
            {symbol ? <FormLabel guide={guide} form={symbol}/> : label}
            {amount && <strong>{amount}{amount !== "See kit" && " " + kind}</strong>}
            {guide.direction && details.size > 1 && <small>{details.size} triggers</small>}
          </h3>
          {!!details.size && <ul>{[...details].map(text => <li key={text}><Detail text={text}/></li>)}</ul>}
          {needs.map((team, j) => <div key={j} className={styles.team}>
            <strong><UsersRound size={15}/>{j > 0 && "+ "}{team.length === 1 ? "Required teammate" : "Choose one"}</strong>
            <div>{team.map(name => <span key={name}><Face name={name} portraits={portraits}/>{name}</span>)}</div>
          </div>)}
        </section>;
      })}
    </div>
    <Link href={"/glossary/" + guide.id + "?group=" + group + "&q=" + encodeURIComponent(entry.name)}>
      Sources and rarities <ArrowUpRight size={17}/>
    </Link>
  </DialogContent>;
}

export function EffectGuide({ guide, index, portraits, titles, date, modes }: Props) {
  const ability = Boolean(guide.direction);
  const action = guide.direction === "GAIN" ? "gain" : "inflict";
  const [selected, setSelected] = useState<Entry>();
  const [search, setSearch] = useState("");
  const [showList, setShowList] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [teamsOnly, setTeamsOnly] = useState(false);
  const [highlight, setHighlight] = useState<Form>();
  const available = ability ? forms.filter(f => guide.entries.some(e => entryForms(e).includes(f))) : [];
  const uniformForm = available.length === 1 && guide.entries.every(e => entryForms(e).includes(available[0]));
  const hasTeams = guide.entries.some(e => e.conditions.some(c => c.needs.length));
  const hasRequiredGroups = guide.entries.some(e => e.conditions.some(c => c.needs.length > 1));
  const image = "/effect-guides/" + guide.slug + ".webp";
  const term = search.trim().toLowerCase();
  const highlighted = highlight ? guide.entries.filter(e => entryForms(e).includes(highlight)) : guide.entries;
  const matches = highlighted.filter(e => (!teamsOnly || e.conditions.some(c => c.needs.length)) &&
    [e.name, ...e.conditions.flatMap(c => c.needs.flat())].some(name => name.toLowerCase().includes(term)));

  return <div className={styles.page}>
    <div className={styles.top}>
      <Link href="/glossary"><ArrowLeft size={15}/> Effect glossary</Link>
      <a href={image} download={"CereBro-" + guide.slug + ".webp"}><Download size={15}/> Save image</a>
    </div>
    <h1>Effect guides</h1>
    <div className={styles.layout}>
      <aside className={styles.side}>
        <nav className={styles.modes} aria-label="Guide type">
          {Object.entries(modes).map(([label, slug]) =>
            <Link key={label} prefetch={false} href={href(slug)} aria-current={slug === guide.slug ? "page" : undefined}>
              {label}
            </Link>
          )}
        </nav>
        <GuidePicker guide={guide} index={index} />
        {uniformForm ? <div className={styles.filters}><FormLabel guide={guide} form={available[0]}/></div> :
          !!available.length && <div className={styles.filters} role="group" aria-label="Highlight champions by effect form">
          {available.map(form => <button key={form} aria-pressed={highlight === form}
            onClick={() => setHighlight(highlight === form ? undefined : form)}>
            <FormLabel guide={guide} form={form}/>
          </button>)}
        </div>}
        <div className={styles.meta}>
          <strong aria-live="polite">{highlight ? `${highlighted.length} of ${guide.entries.length} highlighted` :
            <>{guide.entries.length} {guide.entries.length === 1 ? "champion" : "champions"}{ability && ` who ${action} ${guide.effect}`}</>}</strong>
          <button type="button" aria-expanded={showList} aria-controls="counter-list" onClick={() => setShowList(!showList)}>
            <UsersRound size={15}/>{showList ? "Hide list" : "Show list"}
          </button>
        </div>
        <div id="counter-list" className={styles.list} data-open={showList}>
          <label className={styles.search}><Search size={16}/>
            <input type="search" aria-label="Filter champions and teammates" value={search} onChange={event => setSearch(event.target.value)} placeholder="Champion or teammate"/>
          </label>
          {hasTeams && <button className={styles.toggle} aria-pressed={teamsOnly} onClick={() => setTeamsOnly(!teamsOnly)}>
            <UsersRound size={15}/> Synergies only
          </button>}
          <div className={styles.rows}>
            {matches.map(entry => {
              const first = entry.conditions.find(c => c.needs.length && (teamsOnly || (term && c.needs.flat().some(name => name.toLowerCase().includes(term))))) ?? entry.conditions[0];
              return <button key={entry.name} onClick={() => setSelected(entry)}>
                <Face name={entry.name} portraits={portraits}/>
                <span>{entry.name}<small>{titles[first.group]}{first.amount && " · " + first.amount}</small>
                  {ability && <span className={styles.rowForms}>{entryForms(entry).map(form => <FormLabel guide={guide} key={form} form={form}/>)}</span>}
                  {!!first.needs.length && <span className={styles.allies}>
                    {first.needs.map((team, i) => <span key={i}>
                      {i > 0 && <b>+</b>}
                      {team.map(name => <span key={name} title={name}><Face name={name} portraits={portraits}/></span>)}
                    </span>)}
                  </span>}
                </span>
                <ChevronRight size={15}/>
              </button>;
            })}
            {!matches.length && <p>No matching champions.</p>}
          </div>
        </div>
      </aside>
      <div className={styles.content}>
        <div className={styles.instructions}>
          <p>Tap a portrait for conditions.{hasTeams && (ability && !hasRequiredGroups ? " Small portraits show teammate options." : <> Pick one teammate per group. <b>+</b> joins required groups.</>)}</p>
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
            return <button key={entry.name} aria-label={[entry.name, titles[entry.conditions[0].group], ...(ability ? entryForms(entry) : [])].join(" · ")}
              data-dim={highlight && !entryForms(entry).includes(highlight)}
              title={[entry.name, ...(ability ? entryForms(entry) : [])].join(" · ")} onClick={() => setSelected(entry)}
              style={{ left: x / 10.8 + "%", top: y / 19.2 + "%", width: w / 10.8 + "%", height: h / 19.2 + "%" }}/>;
          })}
        </figure>
        </div>
        {ability && <p>A white ring marks a {guide.direction === "GAIN" ? "buff" : "debuff"}. A solid circle marks a passive. {available.includes("Instant") && "Gold sparks mark instant effects. "}Unmarked champions have no confirmed form.</p>}
        <p>Guide updated {date}. {ability
          ? "Based on recorded abilities. Champions with the effect in their own kit appear once. Check the glossary for rarities and additional synergies."
          : "Resistance reduces an effect and may still let it apply."}</p>
      </div>
    </div>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) setSelected(undefined); }}>
      {selected && <ChampionDetails entry={selected} guide={guide} titles={titles} portraits={portraits}/>}
    </Dialog>
  </div>;
}
