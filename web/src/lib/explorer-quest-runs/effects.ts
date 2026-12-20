export type RunEffect = { iconUrl?: string; color?: string } & (
  | { kind: "ability"; name: string; direction?: "gain" | "inflict" | "unknown" }
  | { kind: "immunity" | "resistance"; name: string; direction?: never }
  | { kind: "category"; name: string; members: number[]; direction?: never }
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

function matchesSelection(
  index: RunEffectIndex, championId: number, stars: number | undefined, selected: readonly number[],
  mode: "all" | "unawakened" | "unconditional",
) {
  const available = index.champions[championId];
  const restrictions = index.rarities?.[championId];
  const signature = mode === "all" ? undefined : index.requiresAwakening?.[championId];
  const conditional = mode === "unconditional" ? index.conditional?.[championId] : undefined;
  const matches = (id: number) => available?.includes(id) &&
    !signature?.includes(id) && !conditional?.includes(id) &&
    (stars === undefined || !restrictions?.[id] || restrictions[id].includes(stars));
  return selected.every(id => {
    const effect = index.effects[id];
    return effect.kind === "category" ? effect.members.some(matches) : matches(id);
  });
}

export function matchesRunEffects(
  index: RunEffectIndex, championId: number, stars: number, selected: readonly number[], isAwakened?: boolean,
) {
  return matchesSelection(index, championId, stars, selected, isAwakened === false ? "unawakened" : "all");
}

export function hasConditionalRunEffects(index: RunEffectIndex, championId: number, selected: readonly number[], stars?: number) {
  return !matchesSelection(index, championId, stars, selected, "unconditional");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRunEffect(effect: unknown, _id: number, effects: unknown[]): effect is RunEffect {
  if (!isRecord(effect) || typeof effect.name !== "string") return false;
  if (effect.iconUrl !== undefined && typeof effect.iconUrl !== "string") return false;
  if (effect.color !== undefined && (typeof effect.color !== "string" || !/^#[0-9a-f]{6}$/i.test(effect.color))) return false;
  const { kind, direction } = effect;
  if (kind === "category") return direction === undefined && Array.isArray(effect.members) && effect.members.length > 0 &&
    effect.members.every(id => {
      const member = effects[id];
      return Number.isInteger(id) && isRecord(member) && member.kind === "ability";
    });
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
