"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeftRight, ArrowRight, Check, ChevronDown, Copy, GitCompareArrows,
  Ellipsis, Layers, ListRestart, LockKeyhole, Pencil, Plus, Trash2, X,
} from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import controls from "./mastery-controls.module.css";
import { MASTERIES } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import { MasteryTree, trees } from "./mastery-tree";
import styles from "./mastery-editor.module.css";

type Ranks = MasteryPreset["ranks"];
type Node = (typeof MASTERIES)[number];
const endpoint = "/api/profile/masteries";

type Props = {
  playerId: string;
  playerName: string;
  initialPresets: MasteryPreset[];
  renderImport?: (apply: (ranks: Record<string, number>) => void) => ReactNode;
};

function Comparison({ base, target, presets, onCompare, close }: {
  presets: MasteryPreset[];
  onCompare: (id: string) => void;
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
  const picker = <label className={controls.control + " " + styles.picker}>
    <select aria-label="Compare with" value={base.id} onChange={event => onCompare(event.target.value)}>
      {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
    </select>
    <ChevronDown size={16} />
  </label>;
  return <section className={styles.compare} aria-label="Compare presets">
    <div className={styles.line}>
      <h2>Compare presets</h2>
      <button className={controls.control} onClick={close}><X size={15} /> Close</button>
    </div>
    <div className={styles.direction}>
      {reverse ? <span>{target.name}</span> : picker}
      <button className={controls.control + " " + controls.square} aria-label="Reverse comparison" onClick={() => setReverse(!reverse)}><ArrowLeftRight size={18} /></button>
      {reverse ? picker : <span>{target.name}</span>}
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
  const [node, setNode] = useState(MASTERIES[0]);
  const [compareId, setCompareId] = useState("");
  const [pending, setPending] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const focusNameOnClose = useRef(false);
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
    setNode(MASTERIES[0]);
    setError("");
  }
  function changePreset(id: string) {
    if (dirty && !window.confirm("Discard your unsaved mastery changes?")) return;
    open(presets.find(preset => preset.id === id));
    focusNameOnClose.current = !id;
  }
  function duplicate() {
    setRenaming(false);
    setSelected("");
    setName((name.trim().slice(0, 41) || "Preset") + " (copy)");
    setCompareId("");
    setError("");
    focusNameOnClose.current = true;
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

  const unknown = MASTERIES.filter(item => item.tree === node.tree && ranks[item.id] == null);
  function fillZeros() {
    if (window.confirm("Set all " + unknown.length + " unknown " + node.tree + " ranks to 0?")) {
      setRanks(current => ({ ...current, ...Object.fromEntries(unknown.map(item => [item.id, 0])) }));
    }
  }

  const total = MASTERIES.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0);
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
        {presets.length > 0 && <label className={controls.control + " " + styles.picker}>
          <Layers size={17} />
          <select aria-label="Saved presets" value={selected} onChange={e => changePreset(e.target.value)}>
            {!saved && <option value="">New preset</option>}
            {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </select>
          <ChevronDown size={16} />
        </label>}
        {(!saved || renaming) && <div className={styles.naming} data-extra={!!presets.length}>
          <input ref={nameInput} className={controls.control + " " + styles.name} aria-label="Preset name"
            placeholder="Preset name" maxLength={48} value={name} onChange={event => setName(event.target.value)} />
          {renaming && saved && <button className={controls.control + " " + controls.square}
            aria-label="Cancel rename" onClick={() => { setName(saved.name); setRenaming(false); setError(""); }}>
            <X size={16} />
          </button>}
        </div>}
        {renderImport?.(values => {
          setRanks(current => ({ ...current, ...values }));
          setCompareId("");
          const first = MASTERIES.find(node => Object.hasOwn(values, node.id));
          if (first) setNode(first);
        })}
        {(presets.length > 0 || unknown.length > 0) && <Menu.Root>
          <Menu.Trigger aria-label="Preset actions" className={controls.control + " " + controls.square}>
            <Ellipsis size={20} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content align="end" sideOffset={6} collisionPadding={10} className={styles.menu}
              onCloseAutoFocus={event => {
                if (focusNameOnClose.current) {
                  focusNameOnClose.current = false;
                  event.preventDefault();
                  nameInput.current?.select();
                }
              }}>
              {presets.length > 0 && <Menu.Item onSelect={() => changePreset("")}><Plus /> New preset</Menu.Item>}
              {saved && <Menu.Item onSelect={() => {
                setRenaming(true);
                setError("");
                focusNameOnClose.current = true;
              }}><Pencil /> Rename preset</Menu.Item>}
              {saved && <Menu.Item onSelect={duplicate}><Copy /> Duplicate</Menu.Item>}
              {presets.length > 0 && <Menu.Item onSelect={() => {
                setCompareId((presets.find(p => p.id !== selected) ?? presets[0]).id);
              }}><GitCompareArrows /> Compare presets</Menu.Item>}
              {!compare && unknown.length > 0 && <Menu.Item onSelect={fillZeros}>
                <ListRestart /> Set unknown {node.tree} ranks to 0
              </Menu.Item>}
              {saved && <>
                <Menu.Separator />
                <Menu.Item className={styles.danger} onSelect={() => { void persist(true); }}>
                  <Trash2 /> Delete preset
                </Menu.Item>
              </>}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>}
      </aside>

      {compare
        ? <Comparison presets={presets} onCompare={setCompareId} base={compare} target={{ name: (name.trim() || "New preset") + (dirty ? " (draft)" : ""), ranks }} close={() => setCompareId("")} />
        : <MasteryTree key={selected} selected={node} select={setNode} ranks={ranks} setRank={setRank} />}

      <footer className={styles.saveBar}>
        <div role="status">
          <strong>{total} {total === 1 ? "point" : "points"} <small>· {recorded}/{MASTERIES.length} recorded</small></strong>
          <p>{pending ? "Updating…" : dirty ? "Unsaved changes" : updated ? "Saved " + updated : "Save at any time"}</p>
        </div>
        <button className={controls.primary} disabled={!dirty} onClick={() => persist()}><Check size={17} /> Save preset</button>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </footer>
    </fieldset>
  </div>;
}
