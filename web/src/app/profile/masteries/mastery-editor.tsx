"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftRight, ArrowRight, Check, ChevronDown, Copy, GitCompareArrows,
  LockKeyhole, Minus, Pencil, Plus, Search, Shield, Sparkles, Swords, Trash2, X,
} from "lucide-react";
import { MASTERIES } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import styles from "./mastery-editor.module.css";

type Ranks = MasteryPreset["ranks"];
type Node = (typeof MASTERIES)[number];
const trees = [
  { name: "Offense", Icon: Swords },
  { name: "Defense", Icon: Shield },
  { name: "Proficiencies", Icon: Sparkles },
] as const;
type Tree = (typeof trees)[number]["name"];
const members = (tree: Tree) => MASTERIES.filter(node => node.tree === tree);
const endpoint = "/api/profile/masteries";

type Props = {
  playerId: string;
  playerName: string;
  initialPresets: MasteryPreset[];
  renderImport?: (apply: (ranks: Record<string, number>) => void) => ReactNode;
};

function RankRow({ node, rank, set }: {
  node: Node;
  rank: number | undefined;
  set: (rank: number | undefined) => void;
}) {
  const { name, maxRank } = node;
  return <li className={styles.row}>
    <div className={styles.label}>
      <span className={styles.icon} data-invested={!!rank} aria-hidden="true">
        <span style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />
      </span>
      <div>
        {name}
        <div className={styles.pips} aria-hidden="true">
          {Array.from({ length: maxRank }, (_, i) => <span key={i} data-filled={i < (rank ?? 0)} />)}
        </div>
      </div>
    </div>
    <div className={styles.stepper}>
      <button aria-label={"Decrease " + name} disabled={!rank} onClick={() => set((rank ?? 1) - 1)}><Minus size={16} /></button>
      <label data-known={rank != null}>
        <span aria-hidden="true">{rank ?? "—"} <small>/ {maxRank}</small></span><ChevronDown size={13} />
        <select aria-label={name + " rank"} value={rank ?? ""}
          onChange={event => set(event.target.value === "" ? undefined : Number(event.target.value))}>
          <option value="">Unknown</option>
          {Array.from({ length: maxRank + 1 }, (_, i) => <option key={i} value={i}>{i} / {maxRank}</option>)}
        </select>
      </label>
      <button aria-label={"Increase " + name} disabled={rank === maxRank} onClick={() => set((rank ?? 0) + 1)}>
        <Plus size={16} />
      </button>
    </div>
  </li>;
}

function Comparison({ base, target, close }: {
  base: MasteryPreset;
  target: Pick<MasteryPreset, "name" | "ranks">;
  close: () => void;
}) {
  const [reverse, setReverse] = useState(false);
  const [changesOnly, setChangesOnly] = useState(true);
  const [from, to] = reverse ? [target, base] : [base, target];
  const known = MASTERIES.filter(node => from.ranks[node.id] != null && to.ranks[node.id] != null);
  const missing = MASTERIES.filter(node => (from.ranks[node.id] == null) !== (to.ranks[node.id] == null));
  const changed = known.filter(node => from.ranks[node.id] !== to.ranks[node.id]);
  function list(nodes: readonly Node[]) {
    return <ul>{nodes.map(({ id, name }) => {
      const a = from.ranks[id], b = to.ranks[id];
      const delta = a == null || b == null ? null : b - a;
      return <li key={id} className={styles.row}>
        {name}
        <span className={styles.delta}>
          {a ?? "Unknown"} <ArrowRight size={14} aria-label="to" /> {b ?? "Unknown"}
          {!!delta && <strong data-increase={delta > 0}>{delta > 0 ? "+" : ""}{delta}</strong>}
        </span>
      </li>;
    })}</ul>;
  }
  return <section className={styles.compare} aria-label="Compare presets">
    <div className={styles.line}>
      <h2>Compare presets</h2>
      <button className={styles.action} onClick={close}><X size={15} /> Close</button>
    </div>
    <div className={styles.direction}>
      <span>{from.name}</span>
      <button aria-label="Reverse comparison" onClick={() => setReverse(!reverse)}><ArrowLeftRight size={18} /></button>
      <span>{to.name}</span>
    </div>
    <div className={styles.line}>
      <p>{changed.length} changed · {known.length} comparable</p>
      <label><input type="checkbox" checked={changesOnly} onChange={event => setChangesOnly(event.target.checked)} /> Changes only</label>
    </div>
    {changesOnly && !changed.length && <p className={styles.note}>
      {known.length ? "All comparable ranks match." : "These presets have no recorded ranks in common."}
    </p>}
    {trees.map(({ name }) => {
      const rows = (changesOnly ? changed : known).filter(node => node.tree === name);
      return rows.length > 0 && <section key={name} data-tree={name}>
        <h3>{name}</h3>{list(rows)}
      </section>;
    })}
    {missing.length > 0 && <details>
      <summary>Missing ranks · {missing.length}</summary>
      {list(missing)}
    </details>}
  </section>;
}

function useWarnBeforeLeaving(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function onLink(event: MouseEvent) {
      if (!(event.target instanceof Element) || event.defaultPrevented || event.button ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest("a");
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin ||
        (link.pathname === location.pathname && link.search === location.search)) return;
      if (!window.confirm("Leave and discard unsaved mastery changes?")) event.preventDefault();
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onLink, true);
    };
  }, [dirty]);
}

export function MasteryEditor(props: Props) {
  // A profile switch must discard the previous profile's entire editing session.
  return <ProfileEditor key={props.playerId} {...props} />;
}

function ProfileEditor({ playerId, playerName, initialPresets, renderImport }: Props) {
  const [presets, setPresets] = useState(initialPresets);
  const [selected, setSelected] = useState(initialPresets[0]?.id ?? "");
  const [name, setName] = useState(initialPresets[0]?.name ?? "");
  const [ranks, setRanks] = useState<Ranks>(initialPresets[0]?.ranks ?? {});
  const [tree, setTree] = useState<Tree>("Offense");
  const [query, setQuery] = useState("");
  const [compareId, setCompareId] = useState("");
  const [pending, setPending] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const saved = presets.find(preset => preset.id === selected);
  const compare = presets.find(preset => preset.id === compareId);
  const recorded = MASTERIES.filter(node => ranks[node.id] != null).length;
  const dirty = name !== (saved?.name ?? "") || MASTERIES.some(node => ranks[node.id] !== saved?.ranks[node.id]);
  useWarnBeforeLeaving(dirty);

  function open(preset?: MasteryPreset) {
    setRenaming(false);
    setSelected(preset?.id ?? "");
    setName(preset?.name ?? "");
    setRanks(preset?.ranks ?? {});
    setCompareId("");
    setQuery("");
    setError("");
  }
  function changePreset(id: string) {
    if (dirty && !window.confirm("Discard your unsaved mastery changes?")) return;
    open(presets.find(preset => preset.id === id));
    if (!id) nameInput.current?.focus();
  }
  function duplicate() {
    setRenaming(false);
    setSelected("");
    setName((name.trim().slice(0, 41) || "Preset") + " (copy)");
    setCompareId("");
    setError("");
    requestAnimationFrame(() => nameInput.current?.select());
  }
  function setRank(id: string, value: number | undefined) {
    setRanks(current => {
      const next = { ...current };
      if (value == null) delete next[id];
      else next[id] = value;
      return next;
    });
  }
  async function persist(remove = false) {
    if (pending) return;
    if (remove && (!saved || !window.confirm("Delete “" + saved.name + "” and any unsaved changes?"))) return;
    if (!remove && !name.trim()) {
      setError("Give your preset a name.");
      nameInput.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: remove ? "DELETE" : saved ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          ...(saved && { id: saved.id, revision: saved.revision }),
          ...(!remove && { name: name.trim(), ranks }),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Couldn’t update your presets. Try again.");
        return;
      }
      const others = presets.filter(preset => preset.id !== selected);
      if (remove) {
        setPresets(others);
        open(others[0]);
      } else {
        const preset: MasteryPreset = result.preset;
        setRenaming(false);
        setSelected(preset.id);
        setName(preset.name);
        setRanks(preset.ranks);
        setPresets([preset, ...others]);
      }
    } catch {
      setError("Couldn’t confirm the update. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const term = query.trim().toLowerCase();
  const matches = term ? MASTERIES.filter(node => node.name.toLowerCase().includes(term)) : members(tree);
  const unknown = matches.filter(node => ranks[node.id] == null);
  const updated = saved && new Date(saved.updatedAt).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

  return <div className={styles.editor}>
    <header className={styles.heading}>
      <h1>Masteries</h1>
      <span><LockKeyhole size={14} /> Private · {playerName}</span>
    </header>
    <fieldset disabled={pending} className={styles.workspace} aria-label="Mastery editor">
      <aside className={styles.presets}>
        <div className={styles.line}>
          {presets.length ? <label className={styles.presetPicker}>
            <select aria-label="Saved presets" value={selected} onChange={e => changePreset(e.target.value)}>
              {!saved && <option value="">New preset</option>}
              {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
            </select>
            <ChevronDown size={16} />
          </label> : <strong>New preset</strong>}
          {saved && <button className={styles.rename} aria-label={renaming ? "Cancel rename" : "Rename preset"}
            aria-expanded={renaming} onClick={() => {
              if (renaming) setName(saved.name);
              else requestAnimationFrame(() => nameInput.current?.select());
              setRenaming(!renaming);
              setError("");
            }}>{renaming ? <X size={16} /> : <Pencil size={15} />}</button>}
          {presets.length > 0 && <button className={styles.action} onClick={() => changePreset("")}><Plus size={16} /> New</button>}
        </div>
        {(!saved || renaming) && <input ref={nameInput} className={styles.name} aria-label="Preset name" placeholder="Preset name, e.g. Questing"
          maxLength={48} value={name} onChange={event => setName(event.target.value)} />}
        {presets.length > 0 && <div className={styles.tools}>
          {saved && <button className={styles.action} onClick={duplicate}><Copy size={15} /> Duplicate</button>}
          <label className={styles.action} data-selected={!!compare}>
            <GitCompareArrows size={16} /> Compare
            <select aria-label="Compare with" value={compareId} onChange={e => setCompareId(e.target.value)}>
              <option value="">Edit ranks</option>
              {presets.map(preset => <option key={preset.id} value={preset.id}>
                {preset.id === selected ? preset.name + " (saved)" : preset.name}
              </option>)}
            </select>
          </label>
          {saved && <button className={styles.trash} aria-label="Delete preset" onClick={() => persist(true)}><Trash2 size={16} /></button>}
        </div>}
        {renderImport?.(values => {
          setRanks(current => ({ ...current, ...values }));
          setCompareId("");
          setQuery("");
          const first = MASTERIES.find(node => Object.hasOwn(values, node.id));
          if (first) setTree(first.tree);
        })}
      </aside>

      {compare
        ? <Comparison key={compare.id} base={compare} target={{ name: (name.trim() || "New preset") + (dirty ? " (draft)" : ""), ranks }} close={() => setCompareId("")} />
        : <section className={styles.ranks} aria-label="Mastery ranks">
          <div className={styles.trees} role="group" aria-label="Mastery trees">
            {trees.map(({ name, Icon }) => {
              const nodes = members(name);
              const count = nodes.filter(node => ranks[node.id] != null).length;
              return <button key={name} data-tree={name} aria-pressed={!term && name === tree}
                onClick={() => { setTree(name); setQuery(""); }}>
                <Icon size={19} /> {name}
                <small>{count} / {nodes.length}</small>
                <span aria-hidden="true" style={{ width: count / nodes.length * 100 + "%" }} />
              </button>;
            })}
          </div>
          <label className={styles.search}>
            <Search size={17} />
            <input aria-label="Search all masteries" placeholder="Search all masteries" type="search" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <div className={styles.line}>
            <p>{term ? matches.length + " matches" : "— means unknown"}</p>
            {!term && unknown.length > 0 && <button className={styles.action} onClick={() => {
              if (window.confirm("Set all " + unknown.length + " unknown " + tree + " ranks to 0?")) {
                setRanks(current => ({ ...current, ...Object.fromEntries(unknown.map(node => [node.id, 0])) }));
              }
            }}>Set unknowns to 0</button>}
          </div>
          {term && !matches.length && <p className={styles.note}>No masteries match this search. Try a shorter name.</p>}
          {trees.map(({ name }) => {
            const rows = matches.filter(node => node.tree === name);
            return rows.length > 0 && <div key={name} data-tree={name}>
              {term && <h3>{name}</h3>}
              <ul>{rows.map(node => <RankRow key={node.id} node={node} rank={ranks[node.id]} set={value => setRank(node.id, value)} />)}</ul>
            </div>;
          })}
        </section>}

      <footer className={styles.saveBar}>
        <div role="status">
          <strong>{recorded} / {MASTERIES.length} recorded</strong>
          <p>{pending ? "Updating…" : dirty ? "Unsaved changes" : updated ? "Saved " + updated : "Save at any time"}</p>
        </div>
        <button className={styles.save} disabled={!dirty} onClick={() => persist()}><Check size={17} /> Save preset</button>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </footer>
    </fieldset>
  </div>;
}
