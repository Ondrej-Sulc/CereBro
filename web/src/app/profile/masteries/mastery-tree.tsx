"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, ImageIcon, Minus, Plus, Search, Shield, Sparkles, Swords, X, ZoomIn, ZoomOut } from "lucide-react";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import { masteryEffectParts } from "@/lib/masteries/effects";
import { MASTERY_PATHS } from "@/lib/masteries/paths";
import { masteryRequirement } from "@/lib/masteries/validation";
import type { MasteryPreset } from "@/lib/masteries/types";
import { rankChange, symbols } from "./mastery-import-comparison";
import { MasteryUnlocks } from "./mastery-unlocks";
import controls from "./mastery-controls.module.css";
import styles from "./mastery-tree.module.css";
import tokens from "@/components/masteries/mastery-token.module.css";

export const trees = [
  { name: "Offense", Icon: Swords },
  { name: "Defense", Icon: Shield },
  { name: "Proficiencies", Icon: Sparkles },
] as const;

const byId = new Map(MASTERIES.map(node => [node.id, node]));
const points = (nodes: readonly Mastery[], ranks: MasteryPreset["ranks"]) =>
  nodes.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0);

function Token({ node, rank }: { node: Mastery; rank?: number }) {
  const token = useRef<HTMLSpanElement>(null);
  const previous = useRef(rank);
  useLayoutEffect(() => {
    if (previous.current === rank) return;
    previous.current = rank;
    if (!window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return;
    token.current?.animate?.([
      { transform: "scale(1)" },
      { transform: "scale(1.12)", filter: "brightness(1.38)", offset: .28 },
      { transform: "scale(1)" },
    ], { duration: 340, easing: "ease-out" });
  }, [rank]);
  return <span ref={token} aria-hidden="true" className={styles.token + " " + tokens.token} data-frame={node.frame}>
    <span style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />
  </span>;
}

function RankEffects({ node, rank }: { node: Mastery; rank?: number }) {
  function effect(level: number, label: string) {
    return <div>
      <dt>{label}</dt>
      <dd>{masteryEffectParts(node.id, level).map((part, i) => typeof part === "string" ? part :
        <strong key={i} data-cost={part.cost}>{part.value}</strong>)}</dd>
    </div>;
  }
  const max = rank === node.maxRank;
  return <dl className={styles.effects} aria-live="polite" aria-atomic="true">
    {!rank ? effect(1, (rank == null ? "Unknown rank" : "Rank 0") + " · Rank 1 preview") : <>
      {effect(rank, "Current · Rank " + rank + (max ? " (max)" : ""))}
      {!max && effect(rank + 1, "Next · Rank " + (rank + 1))}
    </>}
  </dl>;
}

function RankEditor({ node, rank, review, canTap, set, rankRef, requirement, presets }: {
  presets?: readonly MasteryPreset[];
  rankRef?: Props["rankRef"];
  requirement?: string;
  node: Mastery;
  rank: number | undefined;
  review?: Props["review"];
  canTap: boolean;
  set: (rank: number | undefined) => void;
}) {
  const { id, name, maxRank } = node;
  const scanned = review?.scanned[id];
  return <section className={styles.details} aria-label="Selected mastery">
    <div className={styles.identity}>
      <Token node={node} />
      <div>
        <h2>{name}</h2>
        {canTap && <small className={styles.hint}>Tap again for +1</small>}
      </div>
      <div className={controls.control + " " + styles.stepper}>
        <button aria-label={"Decrease " + name} disabled={!rank} onClick={() => set((rank ?? 1) - 1)}><Minus size={16} /></button>
        <label>
          <span aria-hidden="true">{review && rank == null ? "Skip" : <>{rank ?? "—"} <small>/ {maxRank}</small></>}</span><ChevronDown size={13} />
          <select ref={rankRef} aria-label={review ? "Import " + name : name + " rank"} value={rank ?? ""}
            onChange={event => set(event.target.value === "" ? undefined : Number(event.target.value))}>
            <option value="">{review ? "Skip" : "Unknown"}</option>
            {Array.from({ length: maxRank + 1 }, (_, i) => <option key={i} value={i}>{i} / {maxRank}</option>)}
          </select>
        </label>
        <button aria-label={"Increase " + name} disabled={rank === maxRank} onClick={() => set((rank ?? 0) + 1)}>
          <Plus size={16} />
        </button>
      </div>
    </div>
    {requirement && <p className={styles.requirement}>{requirement}</p>}
    {review ? <div className={styles.scanInfo}>
      <span aria-live="polite">
        <b data-change={rankChange(review.before[id], rank)}>
          {rank == null ? "Skipped" : <>{review.before[id] ?? "Unknown"} → {rank}</>}
        </b>
        Scanned {scanned}/{maxRank}
      </span>
      {rank !== scanned && <button onClick={() => set(scanned)}>Restore</button>}
      {rank != null && <button onClick={() => set(undefined)}>Skip</button>}
    </div> : <RankEffects node={node} rank={rank} />}
    {!review && <MasteryUnlocks key={id} node={node} rank={rank} presets={presets} />}
  </section>;
}

type Props = {
  presets?: readonly MasteryPreset[];
  selected: Mastery;
  select: (node: Mastery) => void;
  ranks: MasteryPreset["ranks"];
} & ({
  rankRef?: React.RefObject<HTMLSelectElement | null>;
  setRank: (id: string, value: number | undefined) => void;
  review?: {
    scanned: Record<string, number>;
    preview: string;
    before: MasteryPreset["ranks"];
    tabPoints: Partial<Record<Mastery["tree"], number>>;
  };
} | { setRank?: never; review?: never; rankRef?: never });

// Keep buttons and SVG lines in the same coordinate system as the catalog.
const x = (node: Mastery) => (node.x + 1.25) / 18.5 * 100;
const y = (node: Mastery) => {
  const first = node.tree === "Proficiencies" ? 1 : 0;
  const last = first + (node.tree === "Defense" ? 5 : 6);
  return (node.y - first + 1.25) / (last - first + 2.5) * 100;
};

function MasteryLinks({ tree, ranks }: { tree: Mastery["tree"]; ranks: Props["ranks"] }) {
  const id = useId();
  const live = [], idle = [];
  for (const [from, to] of MASTERY_PATHS[tree]) {
    const a = byId.get(from)!, b = byId.get(to)!;
    const active = !!ranks[from] && !!ranks[to];
    const link = <line key={to} x1={x(a) + "%"} y1={y(a) + "%"} x2={x(b) + "%"} y2={y(b) + "%"} data-active={active} />;
    if (active) live.push(link);
    else idle.push(link);
  }
  // Every branch runs left to right. One gradient keeps the current in sync across forks.
  return <svg className={styles.wires} aria-hidden="true">
    {idle}
    {!!live.length && <>
      <defs>
        <g id={id}>{live}</g>
        <linearGradient id={id + "-flow"} gradientUnits="userSpaceOnUse" x2="50%" spreadMethod="repeat">
          <stop stopColor="#52eaff" stopOpacity="0" />
          <stop offset=".13" stopColor="#7bf9ff" stopOpacity=".45" />
          <stop offset=".21" stopColor="#faffff" />
          <stop offset=".26" stopColor="#a5ffff" stopOpacity="0" />
          <animate attributeName="x1" from="0%" to="50%" dur="2.8s" repeatCount="indefinite" />
          <animate attributeName="x2" from="50%" to="100%" dur="2.8s" repeatCount="indefinite" />
        </linearGradient>
      </defs>
      <use href={"#" + id} className={styles.glow} />
      <use href={"#" + id} className={styles.core} />
      <use href={"#" + id} className={styles.current} stroke={"url(#" + id + "-flow)"} />
    </>}
  </svg>;
}

export function MasteryTree({ selected, select, ranks, setRank, review, rankRef, presets }: Props) {
  const descriptionId = useId();
  const [zoom, setZoom] = useState(false);
  const [query, setQuery] = useState("");
  const [tap, setTap] = useState<{ id: string; added: boolean }>();
  const search = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const { tree } = selected;
  const canTap = !!setRank && !review && tap?.id === selected.id && (ranks[selected.id] ?? 0) < selected.maxRank;
  const nodes = MASTERIES.filter(node => node.tree === tree);
  const editable = (node: Mastery) => !review || review.scanned[node.id] != null;
  const term = query.trim().toLowerCase();
  const matches = term ? MASTERIES.filter(node => node.name.toLowerCase().includes(term)) : [];

  useEffect(() => {
    if (!term) return;
    function dismiss(event: Event) {
      if (!search.current?.contains(event.target as Node)) setQuery("");
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [term]);

  useLayoutEffect(() => {
    const panel = viewport.current, button = active.current;
    if (!panel || !button) return;
    if (!zoom) panel.scrollLeft = 0;
    else if (button.offsetLeft < panel.scrollLeft + button.offsetWidth ||
      button.offsetLeft > panel.scrollLeft + panel.clientWidth - button.offsetWidth) {
      panel.scrollLeft = button.offsetLeft - panel.clientWidth / 2;
    }
  }, [selected, zoom]);

  function choose(node: Mastery, focus = false) {
    setTap(undefined);
    select(node);
    setQuery("");
    if (focus) requestAnimationFrame(() => active.current?.focus({ preventScroll: true }));
  }
  function tapNode(node: Mastery, clicks: number) {
    if (!setRank) return choose(node);
    if (review || !canTap || node.id !== selected.id) {
      select(node);
      setTap(review ? undefined : { id: node.id, added: false });
      return;
    }
    // A double-click can select and add one rank, but never add two.
    if (clicks > 1 && tap?.added) return;
    setTap({ id: node.id, added: true });
    setRank(node.id, (ranks[node.id] ?? 0) + 1);
  }
  function onKey(event: KeyboardEvent<HTMLButtonElement>, node: Mastery) {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (setRank && /^[0-9]$/.test(event.key) && Number(event.key) <= node.maxRank) {
      setRank(node.id, Number(event.key));
    } else if (setRank && (event.key === "+" || event.key === "=")) {
      setRank(node.id, Math.min(node.maxRank, (ranks[node.id] ?? 0) + 1));
    } else if (setRank && event.key === "-") {
      setRank(node.id, Math.max(0, (ranks[node.id] ?? 0) - 1));
    } else if (event.key.startsWith("Arrow")) {
      const horizontal = event.key === "ArrowRight" || event.key === "ArrowLeft";
      const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
      const along = horizontal ? "x" : "y", across = horizontal ? "y" : "x";
      const distance = (n: Mastery) => Math.abs(n[along] - node[along]) + 2 * Math.abs(n[across] - node[across]);
      const next = nodes.filter(n => editable(n) && (n[along] - node[along]) * direction > 0)
        .sort((a, b) => distance(a) - distance(b))[0];
      if (next) choose(next, true);
    } else return;
    if (!event.key.startsWith("Arrow")) choose(node);
    event.preventDefault();
  }

  const zoomControl = <button className={controls.control + " " + controls.square + " " + styles.zoom}
    aria-label={zoom ? "Fit tree" : "Zoom in"} onClick={() => { setZoom(!zoom); setQuery(""); }}>
    {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
  </button>;
  return <section className={styles.board} data-tree={tree} data-review={!!review} aria-label="Mastery ranks">
    <div className={styles.trees} role="group" aria-label="Mastery trees">
      {trees.map(({ name, Icon }) => {
        const group = MASTERIES.filter(node => node.tree === name && editable(node));
        if (!group.length) return null;
        const total = points(group, ranks);
        const screenshot = review?.tabPoints[name];
        const summary = review ? total + " reviewed · " + (screenshot ?? "Unknown") + " on screenshot" : undefined;
        return <button key={name} data-tree={name} aria-pressed={name === tree}
          title={summary} onClick={() => choose(name === tree ? selected : group[0])}>
          <Icon size={18} /> {name}
          <small>{review ? total + " / " + (screenshot ?? "?") + " pts" : total + (total === 1 ? " pt" : " pts")}</small>
        </button>;
      })}
    </div>
    <div className={styles.map}>
      {review ? <div className={styles.scanTools}>
        <span>{nodes.filter(editable).length} of {nodes.length} read</span>
        <a href={review.preview} target="_blank" rel="noopener noreferrer" aria-label={"Open " + tree + " screenshot in a new tab"}>
          <ImageIcon size={16} /> Original
        </a>
        {zoomControl}
      </div> : <div ref={search} onKeyDown={event => {
        if (event.key === "Escape") { setQuery(""); input.current?.focus(); }
      }}>
        <div className={styles.toolbar}>
          <label className={controls.control + " " + styles.search}>
            <Search size={16} />
            <input ref={input} aria-label="Search all masteries" placeholder="Find a mastery" type="search" value={query}
              onChange={event => setQuery(event.target.value)} onKeyDown={event => {
                if (event.key === "Enter" && matches.length) choose(matches[0], true);
              }} />
          </label>
          {query && <button className={controls.control + " " + controls.square} aria-label="Clear search" onClick={() => { setQuery(""); input.current?.focus(); }}><X size={17} /></button>}
          {zoomControl}
        </div>
        {term && <div className={styles.results} role="group" aria-label="Search results">
          {!matches.length && <p>No masteries found.</p>}
          {matches.map(node => <button key={node.id} data-tree={node.tree} onClick={() => choose(node, true)}>
            <Token node={node} /> {node.name} <small>{node.tree}</small>
          </button>)}
        </div>}
      </div>}
      <div ref={viewport} className={styles.viewport} inert={!!term}>
        <div className={styles.canvas} data-zoom={zoom}>
          <MasteryLinks tree={tree} ranks={ranks} />
          {nodes.map(node => {
            const rank = ranks[node.id];
            const current = node.id === selected.id;
            const unread = !editable(node);
            const skipped = review && rank == null;
            const status = unread ? "Not read" : skipped ? "Skipped" : rank == null ? "Unknown" : rank + "/" + node.maxRank;
            const label = node.name + " · " + status;
            const before = review?.before[node.id];
            const change = review && !unread ? rankChange(before, rank) : undefined;
            const ready = canTap && current;
            const description = ready ? "Activate again to increase rank"
              : change === "new" ? "New rank"
              : change === "same" ? "Unchanged"
              : change ? "Rank " + change + " from " + before : undefined;
            return <button key={node.id} className={styles.node} ref={current ? active : null} disabled={unread}
              style={{ left: x(node) + "%", top: y(node) + "%" }}
              title={description ? label + " · " + description : label} aria-label={label} aria-pressed={current}
              aria-describedby={description ? descriptionId + node.id : undefined}
              data-state={rank == null ? "unknown" : rank === node.maxRank ? "max" : rank ? "invested" : "zero"}
              onBlur={() => setTap(undefined)}
              onClick={event => tapNode(node, event.detail)} onKeyDown={event => onKey(event, node)}>
              <Token node={node} rank={rank} />
              {description && <span hidden id={descriptionId + node.id}>{description}</span>}
              {change && <span aria-hidden="true" className={styles.marker} data-change={change}>{symbols[change]}</span>}
              {ready && <Plus aria-hidden="true" className={styles.add} strokeWidth={3} />}
              {!unread && <span className={styles.badge}>{skipped ? "Skip" : (rank ?? "—") + "/" + node.maxRank}</span>}
            </button>;
          })}
        </div>
      </div>
    </div>
    {setRank ? <RankEditor node={selected} rank={ranks[selected.id]} review={review} canTap={canTap} set={value => setRank(selected.id, value)}
      rankRef={rankRef} presets={presets} requirement={review ? undefined : masteryRequirement(selected.id, ranks)} /> :
      <section className={styles.details} aria-label="Selected mastery">
        <div className={styles.identity}>
          <Token node={selected} />
          <h2>{selected.name}</h2>
          <strong className="ml-auto whitespace-nowrap">{ranks[selected.id] ?? "—"} / {selected.maxRank}</strong>
        </div>
        <RankEffects node={selected} rank={ranks[selected.id]} />
      </section>}
  </section>;
}
