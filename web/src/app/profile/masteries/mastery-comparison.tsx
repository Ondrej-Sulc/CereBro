"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeftRight, ChevronDown, X } from "lucide-react";
import { MASTERIES } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import tokens from "@/components/masteries/mastery-token.module.css";
import { trees } from "./mastery-tree";
import styles from "./mastery-comparison.module.css";

export type ComparisonSetup = Pick<MasteryPreset, "id" | "slot" | "name" | "ranks"> & { draft?: boolean };

function Picker({ side, value, setups, choose }: {
  side: "From" | "To";
  value: ComparisonSetup;
  setups: ComparisonSetup[];
  choose: (setup: ComparisonSetup) => void;
}) {
  return <label className={styles.picker}>
    <span aria-hidden="true">{side} · {value.draft ? "Draft" : "Setup"} {value.slot}</span>
    <strong aria-hidden="true">{value.name}<ChevronDown size={16} /></strong>
    <span className={styles.points}>
      {trees.map(({ name, Icon }) => {
        const ranks = MASTERIES.filter(node => node.tree === name).map(node => value.ranks[node.id]);
        return <span key={name} data-tree={name}><Icon size={13} aria-hidden="true" />
          <span className="sr-only">{name} </span>
          {ranks.some(rank => rank != null) ? ranks.reduce((sum, rank) => sum + (rank ?? 0), 0) : "—"}
        </span>;
      })}
    </span>
    <select aria-label={side + " setup"} value={value.id}
      onChange={event => choose(setups[event.target.selectedIndex])}>
      {setups.map(setup => <option key={setup.id} value={setup.id}>
        {setup.draft ? "Draft" : "Setup"} {setup.slot} · {setup.name}
      </option>)}
    </select>
  </label>;
}

export function MasteryComparison({ setups, current, close, returnFocus }: {
  setups: ComparisonSetup[];
  current: ComparisonSetup;
  close: () => void;
  returnFocus: () => void;
}) {
  const [[from, to], setPair] = useState(() => [
    setups.find(item => item.slot === current.slot && item.id !== current.id)
      ?? setups.find(item => item.id !== current.id)!,
    current,
  ]);
  const [filter, setFilter] = useState("Changes");
  const known = MASTERIES.filter(node => from.ranks[node.id] != null && to.ranks[node.id] != null);
  const missing = MASTERIES.filter(node => (from.ranks[node.id] == null) !== (to.ranks[node.id] == null));
  const changed = known.filter(node => from.ranks[node.id] !== to.ranks[node.id]);
  const groups = [
    { label: "Changes", rows: changed },
    { label: "All known", rows: known },
    ...(missing.length ? [{ label: "Missing", rows: missing }] : []),
  ];
  const active = groups.find(group => group.label === filter) ?? groups[0];

  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.panel} onCloseAutoFocus={event => {
        event.preventDefault();
        returnFocus();
      }}>
        <header className={styles.heading}>
          <Dialog.Title>Compare setups</Dialog.Title>
          <Dialog.Close aria-label="Close comparison"><X size={21} /></Dialog.Close>
        </header>
        <Dialog.Description className="sr-only">
          Compare mastery ranks from one setup to another without editing either setup.
        </Dialog.Description>
        <div className={styles.pair}>
          <Picker side="From" value={from} setups={setups}
            choose={next => setPair([next, next.id === to.id ? from : to])} />
          <button aria-label="Reverse comparison" onClick={() => setPair([to, from])}><ArrowLeftRight size={19} /></button>
          <Picker side="To" value={to} setups={setups}
            choose={next => setPair([next.id === from.id ? to : from, next])} />
        </div>
        <div className={styles.filters} role="group" aria-label="Show ranks">
          {groups.map(({ label, rows }) => <button key={label} aria-pressed={active.label === label}
            onClick={() => setFilter(label)}>{label} <span>{rows.length}</span></button>)}
        </div>
        <div className={styles.results} key={[from.id, to.id].sort().join(":") + active.label}
          role="region" aria-label="Mastery ranks" tabIndex={0}>
          {!active.rows.length && <p role="status">{known.length
            ? "All ranks recorded in both setups match."
            : "These setups have no recorded ranks in common."}</p>}
          {active.rows === missing && <p>A dash means the rank wasn’t recorded. It doesn’t count as zero.</p>}
          {trees.map(({ name, Icon }) => {
            const rows = active.rows.filter(node => node.tree === name);
            return rows.length > 0 && <table key={name} data-tree={name} aria-label={name}>
              <thead><tr>
                <th scope="col"><span><Icon size={15} aria-hidden="true" />{name}</span></th>
                <th scope="col">From</th><th scope="col">To</th><th scope="col">Change</th>
              </tr></thead>
              <tbody>{rows.map(({ id, name, frame }) => {
                const a = from.ranks[id], b = to.ranks[id];
                const delta = a == null || b == null ? null : b - a;
                return <tr key={id}>
                  <th scope="row"><span>
                    <span className={tokens.token} data-frame={frame} aria-hidden="true">
                      <span style={{ maskImage: "url(/masteries/" + id + ".svg)" }} />
                    </span>
                    {name}
                  </span></th>
                  <td>{a ?? "—"}</td><td>{b ?? "—"}</td>
                  <td>{delta === null ? "" : delta === 0 ? "0" :
                    <strong data-gain={delta > 0}>{delta > 0 ? "+" : ""}{delta}</strong>}</td>
                </tr>;
              })}</tbody>
            </table>;
          })}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
