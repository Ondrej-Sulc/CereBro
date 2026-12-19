export type RunEffect = { iconUrl?: string } & (
  | { kind: "ability"; name: string; direction?: "gain" | "inflict" | "unknown" }
  | { kind: "immunity" | "resistance"; name: string; direction?: never }
);

/** IDs are positions in this response's dictionary. Never persist them with a run. */
export type RunEffectIndex = {
  effects: RunEffect[];
  champions: Record<string, number[]>;
  /** Effects for which every recorded solo source has an activation condition. */
  conditional?: Record<string, number[]>;
  /** Kit requirements only. The awakening status of an owned copy stays private. */
  requiresAwakening?: Record<string, number[]>;
  /** Champion ID → effect ID → available stars, omitted for unrestricted sources. */
  rarities?: Record<string, Record<string, number[]>>;
};

export function matchesRunEffects(
  index: RunEffectIndex, championId: number, stars: number, selected: readonly number[], isAwakened?: boolean,
) {
  const available = index.champions[championId];
  const restrictions = index.rarities?.[championId];
  const unavailable = isAwakened === false ? index.requiresAwakening?.[championId] : undefined;
  return selected.every(id => available?.includes(id) && !unavailable?.includes(id) &&
    (!restrictions?.[id] || restrictions[id].includes(stars)));
}

export function hasConditionalRunEffects(index: RunEffectIndex, championId: number, selected: readonly number[]) {
  return selected.some(id => index.conditional?.[championId]?.includes(id) || index.requiresAwakening?.[championId]?.includes(id));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRunEffect(effect: unknown): effect is RunEffect {
  if (!isRecord(effect) || typeof effect.name !== "string") return false;
  if (effect.iconUrl !== undefined && typeof effect.iconUrl !== "string") return false;
  const { kind, direction } = effect;
  if (kind === "ability") return direction === undefined || direction === "gain" || direction === "inflict" || direction === "unknown";
  return (kind === "immunity" || kind === "resistance") && direction === undefined;
}

function isRunEffectIndex(index: unknown): index is RunEffectIndex {
  if (!isRecord(index)) return false;
  const { effects, champions, conditional, requiresAwakening, rarities } = index;
  if (!Array.isArray(effects) || !effects.every(isRunEffect)) return false;
  const effectIds = (entries: unknown) => isRecord(entries) && Object.values(entries).every(ids =>
    Array.isArray(ids) && ids.every(id => Number.isInteger(id) && id >= 0 && id < effects.length));
  return effectIds(champions) && (conditional === undefined || effectIds(conditional)) &&
    (requiresAwakening === undefined || effectIds(requiresAwakening)) &&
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
