"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { enforcedRules } from "@/lib/explorer-planning/guide-rules";
import { resolveRoute } from "@/lib/explorer-planning/route";
import type { PlanSource } from "@/lib/explorer-planning/route-types";
import { decodeState, encodeState, runIdSchema } from "@/lib/explorer-quest-runs/state";
import { RUN_TITLE_MAX } from "@/lib/explorer-quest-runs/types";
import { progressOf, type Draft } from "./run-draft";
import type { PlanScreenProps } from "./scene";

const lifetime = 2 * 60 * 60 * 1000;
const maxSize = 1_000_000;
const prefix = "cerebro:run-draft:v1:";
const revision = z.number().int().positive().max(2147483647);
const entry = z.strictObject({
  key: z.string(), updated: z.number().int(), revision: revision.nullable(),
  rules: z.string(), title: z.string().max(RUN_TITLE_MAX), focus: z.string().nullable(),
  state: z.unknown(), createKey: z.uuidv4().optional(),
  copyOf: z.strictObject({ id: runIdSchema, revision }).optional(),
});

function storageKey(profile: string | null, source: PlanSource, draft: Draft) {
  return prefix + JSON.stringify([profile, source.key, source.version, draft.guide.scopeKey, draft.saved?.id ?? null]);
}

// A recovered conflict or a sign-in handoff may share its new-run scope
// with an unrelated draft. Keep separate slots, newest first on refresh.
function slots(key: string) {
  try {
    const now = Date.now();
    const records: { slot: string; updated: number }[] = [];
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const slot = sessionStorage.key(i);
      if (!slot?.startsWith(prefix)) continue;
      const raw = sessionStorage.getItem(slot);
      let updated: unknown;
      try { updated = raw && raw.length <= maxSize && JSON.parse(raw)?.updated; }
      catch { /* Drop malformed backups. */ }
      if (typeof updated !== "number" || updated > now || now - updated > lifetime) remove(slot);
      else records.push({ slot, updated });
    }
    records.sort((a, b) => b.updated - a.updated || b.slot.localeCompare(a.slot));
    for (const { slot } of records.splice(24)) remove(slot);
    return records.filter(item => item.slot.startsWith(key + ":"));
  } catch {
    return [];
  }
}

type Offer = { key: string; slot: string; updated: number; asNew: boolean; draft: Draft };

function read(key: string, slot: string, source: PlanSource, { guide, saved }: Draft): Offer | null {
  try {
    const raw = sessionStorage.getItem(slot);
    if (!raw || raw.length > maxSize) return null;
    const item = entry.parse(JSON.parse(raw));
    const age = Date.now() - item.updated;
    if (item.key !== key || age < 0 || age > lifetime || item.rules !== enforcedRules(guide) ||
        Boolean(saved) !== Boolean(item.revision) || (saved && (item.createKey || item.copyOf))) return null;

    const progress = decodeState(item.state);
    const route = resolveRoute(source, { rules: guide.rules, choices: progress.choices, strict: true });
    const known = new Set(source.encounters.map(fight => fight.id));
    if (Object.keys(progress.selections).some(id => !known.has(id))) return null;
    for (const [from, to] of Object.entries(progress.inactiveChoices)) {
      if (Object.hasOwn(route.choices, from) || !Object.hasOwn(source.nodes, from) ||
          source.nodes[from].next.length < 2 || !source.nodes[from].next.includes(to)) return null;
    }
    const focus = route.encounters.find(fight => fight.id === item.focus)?.id ?? route.encounters[0]?.id ?? null;
    const asNew = !!saved && saved.revision !== item.revision;
    return {
      key, slot, updated: item.updated, asNew,
      draft: {
        guide, route, focus, title: item.title, dirty: true, saved: asNew ? null : saved,
        createKey: item.createKey, copyOf: item.copyOf,
        inactiveChoices: progress.inactiveChoices, selections: progress.selections,
        synergyChampionIds: progress.synergyChampionIds, synergyStars: progress.synergyStars ?? {},
      },
    };
  } catch {
    // Invalid tab data and unavailable storage never block the current plan.
    return null;
  }
}

function remove(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
}

function store(active: Map<string, string>, key: string, draft: Draft) {
  try {
    // Never serialize the saved run, share token, guide content or champion catalog.
    const raw = JSON.stringify({
      key, updated: Date.now(), revision: draft.saved?.revision ?? null,
      rules: enforcedRules(draft.guide), title: draft.title, focus: draft.focus,
      state: encodeState(progressOf(draft)),
      ...(!draft.saved && { createKey: draft.createKey, copyOf: draft.copyOf }),
    });
    if (raw.length > maxSize) return false;
    const existing = active.get(key);
    const slot = existing ?? key + ":" + window.crypto.randomUUID();
    sessionStorage.setItem(slot, raw);
    if (!existing) {
      active.set(key, slot);
      slots(key);
    }
    return true;
  } catch {
    return false;
  }
}

/** Tab-only backup. Only the planner can apply a restored draft or decide to save it. */
export function useRunRecovery(
  { workspace, source, location }: PlanScreenProps, draft: Draft, otherDrafts: ReadonlyMap<string, Draft>,
) {
  const { profileId } = workspace;
  const enabled = !workspace.readOnly && !location.share && !location.legacy;
  const key = storageKey(profileId, source, draft);
  const [offer, setOffer] = useState<Offer | null>(null);
  const handedOff = useRef(false);
  const activeSlots = useRef(new Map<string, string>());

  useEffect(() => {
    if (!enabled || draft.dirty || location.resume) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const latest = slots(key)[0];
      setOffer(latest ? read(key, latest.slot, source, draft) : null);
    });
    return () => { active = false; };
  }, [enabled, key, source, draft, location.resume]);

  useEffect(() => {
    if (!enabled || !draft.dirty) return;
    const active = activeSlots.current;
    if (!location.resume || handedOff.current) {
      store(active, key, draft);
      return;
    }
    // Sign-in restores multiple objectives at once. Migrate each after a
    // successful write, or reuse its guest slot if sign-in was canceled.
    handedOff.current = true;
    for (const item of [draft, ...otherDrafts.values()]) {
      if (!item.dirty) continue;
      const guest = storageKey(null, source, item);
      const latest = slots(guest)[0];
      const backup = latest && read(guest, latest.slot, source, item);
      const matches = backup && backup.draft.title === item.title &&
        JSON.stringify(progressOf(backup.draft)) === JSON.stringify(progressOf(item));
      if (matches && !profileId) active.set(guest, latest.slot);
      const written = store(active, storageKey(profileId, source, item), item);
      if (written && profileId && matches) remove(latest.slot);
    }
  }, [enabled, draft, key, location.resume, otherDrafts, profileId, source]);

  const pending = enabled && !draft.dirty && !location.resume && offer?.key === key &&
    offer.draft.guide === draft.guide && (offer.asNew || offer.draft.saved === draft.saved) ? offer : null;

  function clearRecovery(previous: Draft) {
    if (!enabled) return;
    const prior = storageKey(profileId, source, previous);
    const slot = activeSlots.current.get(prior);
    if (slot) remove(slot);
    activeSlots.current.delete(prior);
  }

  function dismissRecovery() {
    if (pending) remove(pending.slot);
    setOffer(null);
  }

  function restoreRecovery() {
    setOffer(null);
    if (!pending) return null;
    const current = read(key, pending.slot, source, draft);
    if (!current || current.updated !== pending.updated) return null;
    if (!current.asNew) activeSlots.current.set(key, current.slot);
    else if (store(activeSlots.current, storageKey(profileId, source, current.draft), current.draft)) remove(current.slot);
    return current.draft;
  }

  return {
    recovery: pending ? { asNew: pending.asNew, title: pending.draft.title } : null,
    dismissRecovery, restoreRecovery, clearRecovery,
  };
}
