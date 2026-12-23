import type { GuideAdvice, PlanGuide } from "@/lib/explorer-planning/guide-types";
import { resolveRoute, RouteError, selectRouteTarget } from "@/lib/explorer-planning/route";
import type { PlanSource, ResolvedRoute, RouteChoices, RouteTarget } from "@/lib/explorer-planning/route-types";
import { decodeState, encodeState } from "@/lib/explorer-quest-runs/state";
import { championRarityKey } from "@/lib/player-quest-selection";
import { defaultRunTitle } from "@/lib/explorer-quest-runs/title";
import {
  RUN_TITLE_MAX, type ExplorerRun, type RunProgress, type RunQuery, type RunSelection, type RunWorkspace,
} from "@/lib/explorer-quest-runs/types";

export type PlanLocation = RunQuery & {
  plan?: string; objective?: string; fight?: string; path?: string;
  node?: string; region?: string; resume?: string; guide?: string;
};

export type Draft = {
  guide: PlanGuide;
  saved: ExplorerRun | null;
  // Generated on the first private create request only. Never URL or share data.
  createKey?: string;
  copyOf?: {id:string; revision:number};
  title: string;
  route: ResolvedRoute;
  inactiveChoices: RouteChoices;
  selections: RunProgress["selections"];
  synergyChampionIds: number[];
  synergyStars: Record<string, number>;
  focus: string | null;
  dirty: boolean;
};

export const emptySelection: RunSelection = { counter:null, prefight:null, revivesUsed:0 };

// Scope keys are stable when a future published guide reuses a built-in slug.
export function addressedGuide(guides: PlanGuide[], objective?: string, saved?: ExplorerRun | null) {
  const exact = guides.find(guide => guide.scopeKey === objective);
  if (saved) {
    const active = guides.find(guide => guide.scopeKey === saved.scopeKey);
    if (!active || (objective && (exact ? exact !== active : objective !== active.slug))) return null;
    return active;
  }
  if (!objective) return guides.find(guide => guide.scopeKey === "base") ?? null;
  if (exact) return exact;
  const matches = guides.filter(guide => guide.slug === objective);
  if (matches.length === 1) return matches[0];
  const authored = matches.filter(guide => guide.scopeKey.startsWith("objective:"));
  return authored.length === 1 ? authored[0] : null;
}

export function planHref(source: PlanSource, params: PlanLocation = {}) {
  const [pathname, existing] = source.explorerHref.split("?");
  const query = new URLSearchParams(existing);
  query.set("plan", "1");
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return `${pathname}?${query}`;
}

export function progressOf(draft: Draft): RunProgress {
  const { route, inactiveChoices, selections, synergyChampionIds, synergyStars } = draft;
  return { choices: route.choices, inactiveChoices, selections, synergyChampionIds, synergyStars };
}

export function activeTeam(draft: Draft, replacing?: { fightId: string; role: "counter" | "prefight"; pairedPrefight?: boolean }) {
  const ids = new Set<number>();
  for (const fight of draft.route.encounters) {
    const selection = draft.selections[fight.id];
    for (const role of ["counter", "prefight"] as const) {
      if (replacing?.fightId === fight.id && (replacing.role === role ||
          (replacing.pairedPrefight && replacing.role === "counter"))) continue;
      const pick = selection?.[role];
      if (pick) ids.add(pick.championId);
    }
  }
  for (const id of draft.synergyChampionIds) ids.add(id);
  return ids;
}

export function newTitle(source: PlanSource, guide: PlanGuide, runs: RunWorkspace["runs"]) {
  const title = guide.scopeKey === "base" ? source.title : guide.shortTitle || guide.title;
  let index = 1;
  const titles = new Set(runs.map(run => run.title));
  for (;;) {
    const candidate = defaultRunTitle(title, index++);
    if (!titles.has(candidate)) return candidate;
  }
}

export function startDraft(
  source: PlanSource, guide: PlanGuide, runs: RunWorkspace["runs"],
  location: PlanLocation = {}, saved: ExplorerRun | null = null,
): Draft {
  const requested = location.fight || location.region;
  // A URL may focus a saved fight but cannot silently alter a player's route.
  const route = resolveRoute(source, saved
    ? { rules: guide.rules, choices: saved.choices, strict: true }
    : { rules: guide.rules, pathIndex: location.path && /^\d+$/.test(location.path) ? Number(location.path) : undefined,
        node: location.node, focusEncounterId: requested });
  const nodeTarget = saved && !requested && location.node ? source.nodes[location.node]?.encounterIds : undefined;
  const focus = route.encounters.find(fight => fight.id === requested || nodeTarget?.includes(fight.id))?.id ??
    route.focusEncounterId ?? route.encounters[0]?.id ?? null;
  return {
    guide, saved, route, focus, title: saved?.title ?? newTitle(source, guide, runs),
    inactiveChoices: saved?.inactiveChoices ?? {}, selections: saved?.selections ?? {},
    synergyChampionIds: saved?.synergyChampionIds ?? [], synergyStars: saved?.synergyStars ?? {}, dirty: false,
  };
}

function withRoute(draft: Draft, next: ResolvedRoute) {
  const prior = { ...draft.inactiveChoices, ...draft.route.choices };
  const inactiveChoices = Object.fromEntries(Object.entries(prior).filter(([id]) => !Object.hasOwn(next.choices,id)));
  const changed = draft.route.nodes.length !== next.nodes.length || draft.route.nodes.some((node, i) => node !== next.nodes[i]);
  return {
    ...draft, inactiveChoices, route: next, dirty: draft.dirty || changed,
    focus: next.focusEncounterId ?? next.encounters.find(fight => fight.id === draft.focus)?.id ?? next.encounters[0]?.id ?? null,
  };
}

export function routeThrough(source: PlanSource, draft: Draft, target: RouteTarget) {
  if ("from" in target) {
    const section = draft.route.sections.find(item => item.kind === "choice" && item.id === target.from);
    const option = section?.kind === "choice" && section.options.find(entry => entry.id === target.to);
    if (option && option.locked) throw new RouteError(option.lockedReason ?? "This branch is unavailable for the current route.");
  }
  const choices = { ...draft.inactiveChoices, ...draft.route.choices };
  const route = selectRouteTarget(source, { choices, rules: draft.guide.rules }, target);
  return withRoute(draft, route);
}

export function applySuggestion(source: PlanSource, draft: Draft, recommendation: RouteChoices) {
  const choices = { ...draft.inactiveChoices, ...draft.route.choices, ...recommendation };
  return withRoute(draft, resolveRoute(source, { choices, rules: draft.guide.rules }));
}

export function changeFight(draft: Draft, id: string, patch: Partial<RunSelection>, pairedPrefight = draft.guide.unlimitedSwaps) {
  const selections = { ...draft.selections };
  const next = { ...emptySelection, ...selections[id], ...patch };
  if (pairedPrefight && "counter" in patch && next.prefight &&
      (next.prefight.championId !== next.counter?.championId || next.prefight.stars !== next.counter.stars)) {
    next.prefight = null;
  }
  if (!next.counter && !next.prefight && !next.revivesUsed) delete selections[id];
  else selections[id] = next;
  return { ...draft, selections, dirty:true };
}

// An inactive branch may retain picks. On re-entry explain duplicate copies
// without throwing away either assignment or treating unknown caps as swaps.
export function swapConflict(draft:Draft) {
  if (!draft.guide.unlimitedSwaps) return null;
  const seen = new Map<string,number>();
  for (const [index,fight] of draft.route.encounters.entries()) {
    const counter = draft.selections[fight.id]?.counter;
    const copy = championRarityKey(counter?.championId,counter?.stars);
    if (!copy) continue;
    const previous = seen.get(copy);
    if (previous) return `Fights ${previous} and ${index+1} use the same champion rarity. Change one counter before saving.`;
    seen.set(copy,index+1);
  }
  return null;
}

// A guest signs in on the same tab. Keep choices out of URLs, logs and other tabs.
// Only a fresh anonymous draft can travel through this handoff. The server still
// validates every field and the signed-in player must explicitly choose Save.
const draftKey = (nonce: string) => `explorer-plan:${nonce}`;
const maxHandoffSize = 1_000_000;
const handoffLifetime = 2 * 60 * 60 * 1000;

export function signInWithDraft(
  source: PlanSource, draft: Draft, otherDrafts: ReadonlyMap<string, Draft>, advice?: GuideAdvice,
) {
  const entries = [draft, ...[...otherDrafts.values()].filter(item => item.dirty)].map(item => {
    if (item.saved || item.copyOf) throw new Error("Open this run again after signing in.");
    return { scopeKey:item.guide.scopeKey, title:item.title, focus:item.focus, state:encodeState(progressOf(item)) };
  });
  const payload = JSON.stringify({ key:source.key, version:source.version, created:Date.now(), entries });
  if (payload.length > maxHandoffSize) throw new Error("Drafts too large.");
  const resume = window.crypto.randomUUID();
  sessionStorage.setItem(draftKey(resume), payload);
  if (sessionStorage.getItem(draftKey(resume)) !== payload) throw new Error("Draft handoff unavailable.");
  // Only the active public variant travels in the address, never its key or contents.
  const guide = advice?.slug === "hero" || advice?.slug === "villain" ? advice.slug : undefined;
  const callbackUrl = planHref(source, { objective:draft.guide.scopeKey, fight:draft.focus ?? undefined, guide, resume });
  return { callbackUrl, loginUrl:`/api/auth/discord-login?${new URLSearchParams({ callbackUrl })}` };
}

export function resumeGuestDrafts(source: PlanSource, guides: PlanGuide[], scopeKey:string, nonce: string) {
  if (!/^[a-f0-9-]{36}$/i.test(nonce)) throw new Error("Invalid sign-in handoff.");
  const key = draftKey(nonce);
  const raw = sessionStorage.getItem(key);
  if (!raw || raw.length > maxHandoffSize) throw new Error("Draft handoff unavailable.");
  const item = JSON.parse(raw);
  if (item?.key !== source.key || item?.version !== source.version || !Array.isArray(item?.entries) ||
      item.entries.length > guides.length || item.entries[0]?.scopeKey !== scopeKey ||
      typeof item.created !== "number" || Date.now() < item.created || Date.now() - item.created > handoffLifetime) {
    throw new Error("Draft expired.");
  }
  // Restore as one unit. Never consume a valid scope if another has gone stale.
  const others = new Map<string,Draft>();
  for (const entry of item.entries) {
    const guide = guides.find(option => option.scopeKey === entry?.scopeKey);
    if (!guide || others.has(guide.scopeKey) || typeof entry.title !== "string" || entry.title.length > RUN_TITLE_MAX) {
      throw new Error("Draft unavailable.");
    }
    const progress = decodeState(entry.state);
    const route = resolveRoute(source, { rules:guide.rules, choices:progress.choices, strict:true });
    const focus = route.encounters.find(fight => fight.id === entry.focus)?.id ?? route.encounters[0]?.id ?? null;
    others.set(guide.scopeKey, {
      guide, saved:null, title:entry.title, route, focus, dirty:true,
      inactiveChoices:progress.inactiveChoices, selections:progress.selections,
      synergyChampionIds:progress.synergyChampionIds, synergyStars:progress.synergyStars ?? {},
    });
  }
  const draft = others.get(scopeKey)!;
  others.delete(scopeKey);
  sessionStorage.removeItem(key);
  return { draft, others };
}
