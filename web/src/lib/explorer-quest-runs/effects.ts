export type RunEffect = { kind: "ability" | "immunity" | "resistance"; name: string };

/** IDs are positions in this response's dictionary. Never persist them with a run. */
export type RunEffectIndex = {
  effects: RunEffect[];
  champions: Record<string, number[]>;
  /** Effects for which every recorded solo source has an activation condition. */
  conditional?: Record<string, number[]>;
  /** Champion ID → effect ID → available stars, omitted for unrestricted sources. */
  rarities?: Record<string, Record<string, number[]>>;
};

export function matchesRunEffects(index: RunEffectIndex, championId: number, stars: number, selected: readonly number[]) {
  const available = index.champions[championId];
  const restrictions = index.rarities?.[championId];
  return selected.every(id => available?.includes(id) && (!restrictions?.[id] || restrictions[id].includes(stars)));
}

export function hasConditionalRunEffects(index: RunEffectIndex, championId: number, selected: readonly number[]) {
  return selected.some(id => index.conditional?.[championId]?.includes(id));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRunEffectIndex(index: unknown): index is RunEffectIndex {
  if (!isRecord(index)) return false;
  const { effects, champions, conditional, rarities } = index;
  if (!Array.isArray(effects) || !effects.every(effect => isRecord(effect) && typeof effect.name === "string" &&
      (effect.kind === "ability" || effect.kind === "immunity" || effect.kind === "resistance"))) return false;
  const effectIds = (entries: unknown) => isRecord(entries) && Object.values(entries).every(ids =>
    Array.isArray(ids) && ids.every(id => Number.isInteger(id) && id >= 0 && id < effects.length));
  return effectIds(champions) && (conditional === undefined || effectIds(conditional)) &&
    (rarities === undefined || (isRecord(rarities) && Object.values(rarities).every(byEffect =>
      isRecord(byEffect) && Object.values(byEffect).every(stars => Array.isArray(stars) && stars.every(Number.isInteger)))));
}

async function fetchRunEffects() {
  const response = await fetch("/api/champions/quest-effects", { credentials: "omit", referrerPolicy: "no-referrer" });
  const index: unknown = response.ok ? await response.json() : null;
  if (!isRunEffectIndex(index)) throw new Error("Champion filters are unavailable.");
  return index;
}

let pending: Promise<RunEffectIndex> | undefined;

/** Share one in-flight request. Leave freshness to the HTTP cache and allow immediate retry. */
export function loadRunEffects(): Promise<RunEffectIndex> {
  return pending ??= fetchRunEffects().finally(() => { pending = undefined; });
}
