"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Download, Search, UsersRound, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Guide, guideProps } from "@/lib/data/effect-guides";
import styles from "./guides.module.css";

type Props = ReturnType<typeof guideProps>;
type Entry = Guide["entries"][number];
const href = (slug: string) => "/glossary/guides/" + slug;

function GuidePicker({ guide, index }: Pick<Props, "guide" | "index">) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = index.filter(g => g.effect.toLowerCase().includes(q) || g.search.includes(q));
  const position = index.findIndex(g => g.slug === guide.slug);
  return <div className={styles.picker}>
    <Link prefetch={false} aria-label="Previous effect" href={href(index[(position + index.length - 1) % index.length].slug)}><ChevronLeft size={18}/></Link>
    <details onKeyDown={event => {
      if (event.key === "Escape") {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }}>
      <summary>{guide.effect}<ChevronDown size={16}/></summary>
      <div className={styles.menu}>
        <label className={styles.search}>
          <Search size={16}/>
          <input type="search" aria-label="Find a guide by effect or champion" placeholder="Effect or champion" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <nav aria-label="Effect guides">
          {matches.map(g => <Link prefetch={false} key={g.slug} href={href(g.slug)}
            aria-current={g.slug === guide.slug ? "page" : undefined}
            onClick={event => { if (g.slug === guide.slug) event.currentTarget.closest("details")?.removeAttribute("open"); }}>
            {g.effect}<span>{g.count}</span>
          </Link>)}
          {!matches.length && <p>No matching guides.</p>}
        </nav>
      </div>
    </details>
    <Link prefetch={false} aria-label="Next effect" href={href(index[(position + 1) % index.length].slug)}><ChevronRight size={18}/></Link>
  </div>;
}

function Face({ name, portraits }: { name: string; portraits: Props["portraits"] }) {
  // The same assets are used by the champion catalog. Alternative text sits alongside each face.
  // eslint-disable-next-line @next/next/no-img-element
  return <img width="40" height="40" alt="" loading="lazy" src={portraits[name]} className={styles.face} />;
}

export function EffectGuide({ guide, index, portraits, titles, date }: Props) {
  const [selected, setSelected] = useState<Entry>();
  const [search, setSearch] = useState("");
  const [showList, setShowList] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [teamsOnly, setTeamsOnly] = useState(false);
  const hasTeams = guide.entries.some(e => e.conditions.some(c => c.needs.length));
  const image = "/effect-guides/" + guide.slug + ".webp";
  const term = search.trim().toLowerCase();
  const matches = guide.entries.filter(e => (!teamsOnly || e.conditions.some(c => c.needs.length)) &&
    [e.name, ...e.conditions.flatMap(c => c.needs.flat())].some(name => name.toLowerCase().includes(term)));

  return <div className={styles.page}>
    <div className={styles.top}>
      <Link href="/glossary"><ArrowLeft size={15}/> Effect glossary</Link>
      <a href={image} download={"CereBro-" + guide.slug + ".webp"}><Download size={15}/> Save image</a>
    </div>
    <h1>Effect guides</h1>
    <div className={styles.layout}>
      <aside className={styles.side}>
        <GuidePicker guide={guide} index={index} />
        <div className={styles.meta}>
          <Link href={"/glossary/" + guide.id}>{guide.entries.length} {guide.entries.length === 1 ? "champion" : "champions"} · Full glossary entry <ArrowUpRight size={14}/></Link>
          <button type="button" aria-expanded={showList} aria-controls="counter-list" onClick={() => setShowList(!showList)}>
            <UsersRound size={15}/>{showList ? "Hide list" : "Show list"}
          </button>
        </div>
        <div id="counter-list" className={styles.list} data-open={showList}>
          <label className={styles.search}><Search size={16}/>
            <input type="search" aria-label="Filter counters and teammates" value={search} onChange={event => setSearch(event.target.value)} placeholder="Counter or teammate"/>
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
          <p>Tap a portrait for conditions.{hasTeams && <> Pick one teammate per group. <b>+</b> joins required groups.</>}</p>
          <button aria-pressed={zoom} aria-label="Zoom poster" onClick={() => setZoom(!zoom)}>
            {zoom ? <ZoomOut size={18}/> : <ZoomIn size={18}/>}
          </button>
        </div>
        <div className={styles.viewport}>
        <figure className={styles.poster} data-zoom={zoom}>
          {/* Keep the original aspect ratio and full resolution for the portrait targets and download. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} width="1080" height="1920" alt={guide.effect + " counters"} />
          {guide.entries.map(entry => {
            const [x,y,w,h] = entry.rect;
            return <button key={entry.name} aria-label={entry.name + " · " + titles[entry.conditions[0].group]}
              title={entry.name} onClick={() => setSelected(entry)}
              style={{ left: x / 10.8 + "%", top: y / 19.2 + "%", width: w / 10.8 + "%", height: h / 19.2 + "%" }}/>;
          })}
        </figure>
        </div>
        <p>Guide updated {date}. Resistance reduces an effect and may still let it apply.</p>
      </div>
    </div>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) setSelected(undefined); }}>
      {selected && <DialogContent aria-describedby={undefined} className={styles.dialog}>
        <DialogClose aria-label="Close champion details" className={styles.close}><X size={18}/></DialogClose>
        <DialogTitle className={styles.title}><Face name={selected.name} portraits={portraits}/>{selected.name}</DialogTitle>
        {selected.conditions.map((condition, i) => <section key={i}>
          <h3>{titles[condition.group]}{condition.amount && " · " + condition.amount + (condition.amount === "See kit" ? "" : " " + condition.kind)}</h3>
          {(!condition.needs.length || !condition.detail.startsWith("Requires ")) && <p>{condition.detail}</p>}
          {condition.needs.map((team, j) => <div key={j} className={styles.team}>
            <strong>{j > 0 && "+ "}{team.length === 1 ? "Required teammate" : "Choose one"}</strong>
            <div>{team.map(name => <span key={name}><Face name={name} portraits={portraits}/>{name}</span>)}</div>
          </div>)}
        </section>)}
        <Link href={"/glossary/" + guide.id + "?group=" + (selected.conditions[0].group < 3 ? "IMMUNITY" : "RESISTANCE") + "&q=" + encodeURIComponent(selected.name)}>Check sources and rarities <ArrowUpRight size={15}/></Link>
      </DialogContent>}
    </Dialog>
  </div>;
}
