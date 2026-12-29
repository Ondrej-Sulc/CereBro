"use client";

import { ProductEvents } from "@/lib/observability/events";
import { trackMastery } from "./usage";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight, Check, Copy, GitCompareArrows,
  Ellipsis, ListRestart, Pencil, RotateCcw, ShieldCheck, Trash2, Undo2, Users, X,
} from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import controls from "./mastery-controls.module.css";
import { MASTERIES } from "@/lib/masteries/catalog";
import { editMasteryRank, type MasteryDraft } from "@/lib/masteries/paths";
import type { MasteryPreset } from "@/lib/masteries/types";
import type { ImportContext } from "./mastery-import";
import { MasteryTree, trees } from "./mastery-tree";
import { MasteryComparison, type ComparisonSetup } from "./mastery-comparison";
import { MasteryBudget } from "./mastery-budget";
import { defaultName, setupFor, slots, useMasteryDrafts } from "./mastery-drafts";
import styles from "./mastery-editor.module.css";

type Ranks = MasteryPreset["ranks"];
const points = (ranks: Ranks) => MASTERIES.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0);
const endpoint = "/api/profile/masteries";

type Props = {
  playerId: string;
  playerName: string;
  initialPresets: MasteryPreset[];
  renderImport?: (context: ImportContext) => ReactNode;
};

function RefundDialog({ proposal, confirm, close, focusUndo }: {
  proposal: MasteryDraft;
  confirm: () => void;
  close: () => void;
  focusUndo: () => void;
}) {
  const trigger = useRef<HTMLElement | null>(null);
  if (!proposal.removal) return null;
  const { before, id, refunded, tree } = proposal.removal;
  const root = MASTERIES.find(node => node.id === id)!;
  const dependents = MASTERIES.filter(node => node.id !== id && before[node.id] !== proposal.ranks[node.id]);
  return <AlertDialog.Root open onOpenChange={open => { if (!open) close(); }}>
    <AlertDialog.Portal>
      <AlertDialog.Overlay className={styles.backdrop} />
      <AlertDialog.Content className={styles.refund} data-tree={root.tree}
        onOpenAutoFocus={() => { trigger.current = document.activeElement as HTMLElement; }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          // The decrement button becomes disabled at rank zero.
          if (tree || trigger.current?.matches(":disabled")) focusUndo();
          else trigger.current?.focus({ preventScroll: true });
        }}>
        <AlertDialog.Title>Reset {tree ?? root.name}?</AlertDialog.Title>
        <AlertDialog.Description>
          {tree ? "Only invested ranks in this tree will reset. Unknown ranks and other trees stay unchanged." :
            (dependents.length === 1 ? "One dependent mastery will" : dependents.length + " dependent masteries will") + " also reset to zero in this draft."}
        </AlertDialog.Description>
        <ul aria-label="Ranks to reset">
          {[root, ...dependents].map(node => <li key={node.id}>
            <span className={styles.symbol} aria-hidden="true" style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />
            {node.name}
            <span className={styles.change}>{before[node.id]} <ArrowRight size={14} aria-label="to" /> 0</span>
          </li>)}
        </ul>
        <footer>
          <AlertDialog.Cancel className={controls.control}>Cancel</AlertDialog.Cancel>
          <AlertDialog.Action className={controls.primary} onClick={confirm}>Refund {refunded} {refunded === 1 ? "point" : "points"}</AlertDialog.Action>
        </footer>
      </AlertDialog.Content>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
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
      if (!window.confirm("This browser couldn’t store your mastery draft. Leave and lose unsaved changes?")) event.preventDefault();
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
  const slotDescription = useId();
  const { drafts, write, undo: cleanUndo } = useMasteryDrafts(playerId, presets);
  const [selectedSlot, setSlot] = useState<number>();
  const latest = slots.filter(n => drafts[n]).sort((a, b) => drafts[b]!.edited - drafts[a]!.edited)[0];
  const slot = selectedSlot ?? latest ?? initialPresets[0]?.slot ?? 1;
  const saved = presets.find(preset => preset.slot === slot);
  const local = drafts[slot];
  const setup = local ?? setupFor(slot, saved);
  const { name, isDefense } = setup;
  const draft = cleanUndo[slot] ?? setup.draft;
  const stale = local && local.revision !== (saved?.revision ?? 0);
  const dirty = !!local;
  const [proposal, setProposal] = useState<MasteryDraft>();
  const { ranks, allocation, removal } = draft;
  const undo = removal ?? allocation;
  const undoLabel = removal?.tree ? "Undo tree reset" : removal ? "Undo path removal" : "Undo path allocation";
  const undoButton = useRef<HTMLButtonElement>(null);
  const rankRef = useRef<HTMLSelectElement>(null);
  const [node, setNode] = useState(MASTERIES[0]);
  const [comparing, setComparing] = useState(false);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const focusNameOnClose = useRef(false);
  const defense = presets.find(preset => preset.isDefense);
  const freeSlot = slots.find(n => !drafts[n] && !presets.some(preset => preset.slot === n));
  const choices: ComparisonSetup[] = [...presets];
  for (const n of slots) {
    const entry = drafts[n];
    if (entry) choices.push({
      id: "draft-" + n, slot: n, draft: true,
      name: entry.name.trim() || defaultName(n), ranks: entry.draft.ranks,
    });
  }
  const current = choices.find(choice => choice.slot === slot && !!choice.draft === dirty) ?? choices[0];
  useWarnBeforeLeaving(slots.some(n => drafts[n]?.temporary));

  function update(change: Partial<ReturnType<typeof setupFor>>) {
    setSlot(slot);
    write(slot, { name, isDefense, draft, ...change });
  }
  function setDraft(next: MasteryDraft) { update({ draft: next }); }
  function discard() {
    if (!window.confirm("Discard the local draft for Setup " + slot + "?")) return;
    setSlot(slot);
    write(slot);
    setRenaming(false);
    setError("");
  }

  function open(nextSlot: number) {
    setRenaming(drafts[nextSlot]?.name.trim() === "");
    setSlot(nextSlot);
    setNode(MASTERIES[0]);
    setError("");
  }
  const applyImport: ImportContext["apply"] = (values, target, defense) => {
    const destination = drafts[target] ?? setupFor(target, presets.find(p => p.slot === target));
    if (target !== slot) open(target);
    else setSlot(target);
    write(target, { name: destination.name, isDefense: defense ?? destination.isDefense,
      draft: { ranks: { ...destination.draft.ranks, ...values } } });
    const first = MASTERIES.find(node => Object.hasOwn(values, node.id));
    if (first) setNode(first);
    return true;
  };
  function duplicate() {
    if (!freeSlot) return;
    setSlot(freeSlot);
    write(freeSlot, { draft: { ranks }, isDefense: false, name: (name.trim().slice(0, 41) || defaultName(slot)) + " (copy)" });
    setRenaming(true);
    setError("");
    focusNameOnClose.current = true;
  }
  function setRank(id: string, value: number | undefined) {
    const next = editMasteryRank(draft, id, value);
    if (next === draft) return;
    if (next.removal) setProposal(next);
    else setDraft(next);
  }
  async function persist(remove = false) {
    if (pending) return;
    if (remove && (!saved || !window.confirm("Delete “" + saved.name + "” and any unsaved changes?"))) return;
    if (!remove && !name.trim()) {
      setRenaming(true);
      setError("Give your setup a name.");
      nameInput.current?.focus();
      return;
    }
    if (!remove && stale && !window.confirm("This draft is based on an older version. Replace the newer saved setup with this draft?")) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: remove ? "DELETE" : saved ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          ...(saved && { id: saved.id, revision: saved.revision }),
          ...(!saved && { slot }),
          ...(!remove && { name: name.trim(), ranks, isDefense }),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Couldn’t update your setups. Try again.");
        return;
      }
      write(slot);
      if (remove) {
        const others = presets.filter(preset => preset.slot !== slot);
        setPresets(others);
        open(slots.find(n => n !== slot && drafts[n]) ?? others[0]?.slot ?? 1);
      } else {
        // Moving AW defense increments the previous setup’s revision. Preserve
        // any edits in that slot without silently reassigning defense on save.
        if (isDefense && defense && defense.slot !== slot) {
          const previous = drafts[defense.slot];
          const demoted = result.presets.find((p: MasteryPreset) => p.id === defense.id);
          if (previous && previous.revision === defense.revision && demoted?.revision === defense.revision + 1) {
            write(defense.slot, { name: previous.name, draft: previous.draft, isDefense: false }, demoted, true);
          }
        }
        setSlot(slot);
        setRenaming(false);
        setPresets(result.presets);
        trackMastery(ProductEvents.masterySetupSaved, { operation: saved ? "update" : "create" });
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
      setDraft({ ranks: { ...ranks, ...Object.fromEntries(unknown.map(item => [item.id, 0])) } });
    }
  }

  const invested = MASTERIES.filter(item => item.tree === node.tree && ranks[item.id] > 0);
  function resetTree() {
    if (!invested.length) return;
    const cleared = { ...ranks };
    for (const item of invested) cleared[item.id] = 0;
    setProposal({ ranks: cleared, removal: {
      id: invested[0].id, tree: node.tree, before: ranks, refunded: points(ranks) - points(cleared),
    } });
  }
  const updated = saved && new Date(saved.updatedAt).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

  return <div className={styles.editor}>
    <header className={styles.heading}>
      <h1>Masteries</h1>
      <span><Users size={14} aria-hidden="true" /> {playerName} · Your current alliance can view saved setups. Drafts stay private.</span>
    </header>
    <fieldset disabled={pending} className={styles.workspace} aria-label="Mastery editor">
      <aside className={styles.setups}>
        <div className={styles.slots} role="group" aria-label="Mastery setups">
          {slots.map(n => {
            const active = slot === n;
            const setup = presets.find(preset => preset.slot === n);
            const label = defaultName(n);
            const title = drafts[n]?.name.trim() ?? setup?.name;
            const values = drafts[n]?.draft.ranks ?? setup?.ranks;
            const count = values && points(values);
            const summary = title && title !== label ? title : values
              ? count + (count === 1 ? " point" : " points") : "Empty";
            const marked = isDefense ? active : !active && setup?.isDefense;
            const totals = trees.map(({ name }) => MASTERIES.reduce((sum, item) =>
              sum + (item.tree === name ? values?.[item.id] ?? 0 : 0), 0));
            const description = [drafts[n] && "Draft", marked && "AW defense",
              values && trees.map(({ name }, i) => name + " " + totals[i]).join(", ")].filter(Boolean).join(" · ");
            return <button key={n} aria-pressed={active} data-defense={!!marked} onClick={() => { if (!active) open(n); }}
              aria-describedby={description ? slotDescription + n : undefined}
              aria-label={label + " · " + summary + (marked ? " · Defense" : "")} title={[summary, description].filter(Boolean).join(" · ")}>
              <span>{label}{drafts[n] && <i className={styles.draftDot} />}{marked && <ShieldCheck size={16} aria-hidden="true" />}</span>
              <strong>{summary}</strong>
              {description && <span hidden id={slotDescription + n}>{description}</span>}
              {values && <span className={styles.split} aria-hidden="true">
                {trees.map(({ name, Icon }, i) => <span key={name} data-tree={name}><Icon size={12} />{totals[i]}</span>)}
              </span>}
            </button>;
          })}
        </div>
        <div className={styles.actions}>
          <button role="switch" aria-checked={isDefense} className={styles.defense}
            onClick={() => update({ isDefense: !isDefense })}>
            <span aria-hidden="true" /> Use for defense
          </button>
          {renderImport?.({ slot, presets, drafts, apply: applyImport })}
          <Menu.Root>
            <Menu.Trigger ref={actionsButton} aria-label="Setup actions" className={controls.control + " " + controls.square}>
              <Ellipsis size={20} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="end" sideOffset={6} collisionPadding={10} className={styles.menu}
                onCloseAutoFocus={event => {
                  if (comparing) event.preventDefault();
                  if (focusNameOnClose.current) {
                    focusNameOnClose.current = false;
                    event.preventDefault();
                    nameInput.current?.select();
                  }
                }}>
                <Menu.Item onSelect={() => {
                  setRenaming(true);
                  setError("");
                  focusNameOnClose.current = true;
                }}><Pencil /> Rename setup</Menu.Item>
                {saved && freeSlot && <Menu.Item onSelect={duplicate}><Copy /> Duplicate</Menu.Item>}
                {choices.length > 1 && <Menu.Item onSelect={() => setComparing(true)}><GitCompareArrows /> Compare setups</Menu.Item>}
                {unknown.length > 0 && <Menu.Item onSelect={fillZeros}>
                  <ListRestart /> Set unknown {node.tree} ranks to 0
                </Menu.Item>}
                {invested.length > 0 && <Menu.Item onSelect={resetTree}>
                  <RotateCcw /> Reset {node.tree} tree
                </Menu.Item>}
                {dirty && <Menu.Item onSelect={discard}><Undo2 /> Discard draft</Menu.Item>}
                {saved && <>
                  <Menu.Separator />
                  <Menu.Item className={styles.danger} onSelect={() => { void persist(true); }}>
                    <Trash2 /> Delete setup
                  </Menu.Item>
                </>}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        </div>
        {(renaming || (local?.recovered && !name.trim())) && <div className={styles.naming}>
          <input ref={nameInput} className={controls.control + " " + styles.name} aria-label="Setup name"
            placeholder="Setup name" maxLength={48} value={name} onChange={event => { setRenaming(true); update({ name: event.target.value }); }} />
          <button className={controls.control + " " + controls.square}
            aria-label="Cancel rename" onClick={() => { update({ name: saved?.name ?? defaultName(slot) }); setRenaming(false); setError(""); }}>
            <X size={16} />
          </button>
        </div>}
        {(local?.recovered || stale) && <div className={styles.recovered}>
          <span>{stale ? "The saved setup changed since this draft was started." : "Draft restored from this browser."}</span>
          <button onClick={discard}>Discard</button>
        </div>}
        {isDefense && defense && defense.slot !== slot &&
          <p role="status" className={styles.transfer}>Saving will replace Setup {defense.slot} as your defense setup.</p>}
      </aside>

      <MasteryTree key={slot} rankRef={rankRef} selected={node} select={setNode} ranks={ranks} setRank={setRank} presets={presets} />

      <footer className={styles.saveBar}>
        <MasteryBudget playerId={playerId} ranks={ranks} rankRef={rankRef} onSelect={setNode}>
          {pending ? "Updating…" : local?.temporary ? "Unsaved · storage unavailable" : removal ? removal.refunded + (removal.refunded === 1 ? " point refunded" : " points refunded") : allocation
            ? allocation.added + (allocation.added === 1 ? " prerequisite added" : " prerequisites added")
            : dirty ? "Draft on this device" : updated ? "Saved " + updated : "Save at any time"}
        </MasteryBudget>
        {undo && <button ref={undoButton} className={styles.undo} title={undoLabel} aria-label={undoLabel}
          onClick={() => setDraft({ ranks: undo.before })}><Undo2 size={17} /> Undo</button>}
        <button className={controls.primary} disabled={!dirty} onClick={() => persist()}><Check size={17} /> Save setup</button>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </footer>
    </fieldset>
    {comparing && <MasteryComparison setups={choices} current={current}
      close={() => setComparing(false)} returnFocus={() => actionsButton.current?.focus()} />}
    {proposal && <RefundDialog proposal={proposal} confirm={() => setDraft(proposal)} close={() => setProposal(undefined)}
      focusUndo={() => undoButton.current?.focus({ preventScroll: true })} />}
  </div>;
}
