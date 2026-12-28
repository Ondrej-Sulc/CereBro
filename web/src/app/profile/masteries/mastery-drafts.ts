import { useState, useSyncExternalStore } from "react";
import { CATALOG_VERSION, MASTERIES } from "@/lib/masteries/catalog";
import type { MasteryDraft } from "@/lib/masteries/paths";
import type { MasteryPreset } from "@/lib/masteries/types";

export const slots = [1, 2, 3];
export const defaultName = (slot: number) => "Setup " + slot;
const caps = new Map(MASTERIES.map(node => [node.id, node.maxRank]));
const key = (playerId: string, slot: number) => `cerebro:mastery-draft:${playerId}:${slot}`;

type Setup = { name: string; isDefense: boolean; draft: MasteryDraft };
type Entry = Setup & { revision: number; edited: number; recovered?: boolean; temporary?: boolean };
type Entries = Partial<Record<number, Entry>>;

export function setupFor(slot: number, preset?: MasteryPreset): Setup {
  return {
    name: preset?.name ?? defaultName(slot),
    isDefense: preset?.isDefense ?? false,
    draft: { ranks: preset?.ranks ?? {} },
  };
}

function changed(setup: Setup, slot: number, saved?: MasteryPreset) {
  return setup.name !== (saved?.name ?? defaultName(slot)) || setup.isDefense !== !!saved?.isDefense ||
    MASTERIES.some(({ id }) => setup.draft.ranks[id] !== saved?.ranks[id]);
}

function recover(playerId: string, presets: MasteryPreset[]) {
  const entries: Entries = {};
  for (const slot of slots) {
    try {
      const raw = localStorage.getItem(key(playerId, slot));
      if (!raw) continue;
      const saved = presets.find(preset => preset.slot === slot);
      const { version, id, revision, name, isDefense, ranks, edited } = JSON.parse(raw);
      // A replacement in the same slot must never pick up the old setup's draft.
      if (version !== CATALOG_VERSION || id !== (saved?.id ?? null) ||
        !Number.isSafeInteger(revision) || revision < 0 || !Number.isFinite(edited) ||
        typeof name !== "string" || name.length > 48 || name.includes("\0") ||
        typeof isDefense !== "boolean" || !ranks || typeof ranks !== "object" || Array.isArray(ranks) ||
        !Object.entries(ranks).every(([key, rank]) => typeof rank === "number" &&
          Number.isInteger(rank) && rank >= 0 && rank <= (caps.get(key) ?? -1))) continue;
      const entry = { name, isDefense, draft: { ranks }, revision, edited, recovered: true };
      if (changed(entry, slot, saved)) entries[slot] = entry;
    } catch { /* An unreadable slot must not hide the other drafts. */ }
  }
  return entries;
}

const subscribe = () => () => {};
const empty: Entries = {};

// Read once per profile mount. Other tabs must never replace a live editing session.
export function useMasteryDrafts(playerId: string, presets: MasteryPreset[]) {
  const [entries, setEntries] = useState(() => recover(playerId, presets));
  const [undo, setUndo] = useState<Partial<Record<number, MasteryDraft>>>({});
  const drafts = useSyncExternalStore(subscribe, () => entries, () => empty);

  function write(slot: number, setup?: Setup, base = presets.find(p => p.slot === slot), rebase = false) {
    const next: Entry | undefined = setup && changed(setup, slot, base) ? {
      ...setup, edited: Date.now(), recovered: false,
      revision: (rebase ? base?.revision : drafts[slot]?.revision ?? base?.revision) ?? 0,
    } : undefined;
    try {
      if (!next) localStorage.removeItem(key(playerId, slot));
      else localStorage.setItem(key(playerId, slot), JSON.stringify({
        version: CATALOG_VERSION, id: base?.id ?? null, revision: next.revision, edited: next.edited,
        name: next.name, isDefense: next.isDefense, ranks: next.draft.ranks,
      }));
    } catch {
      if (next) next.temporary = true;
    }
    setEntries(current => ({ ...current, [slot]: next }));
    // A refund can return the setup to its saved ranks. Keep Undo available
    // without treating the clean setup as an unsaved draft.
    setUndo(current => ({ ...current, [slot]: !next && (setup?.draft.removal || setup?.draft.allocation)
      ? setup.draft : undefined }));
  }
  return { drafts, write, undo };
}
