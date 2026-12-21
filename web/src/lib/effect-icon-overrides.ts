import "server-only";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import { effectIconSymbols, type EffectIconOverride } from "./effect-icons";
import { isOfficialEffectIcon } from "./game-icon-url";
import { prisma } from "./prisma";

const prefix = "effect-icon:";
export const effectIconTag = "effect-icon-overrides";
export const effectIconKey = (id: number) => prefix + id;
export const effectId = z.int32().positive();
const modifier = z.enum(["up", "down", "slash", "remove", "duration"]).optional();
export const effectIconChoice = z.union([
  z.strictObject({ symbol: z.enum(effectIconSymbols), modifier }),
  z.strictObject({ abilityId: effectId, modifier }),
]);

export function readEffectIconChoice(value: string) {
  try {
    return effectIconChoice.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

// Preserve the selected source even when several abilities share an icon.
type SavedOverride = EffectIconOverride & { abilityId?: number };

// Resolve IDs at read time to follow renames and re-check artwork after imports.
async function loadOverrides(): Promise<Record<string, SavedOverride>> {
  const rows = await prisma.systemConfig.findMany({
    where: { key: { startsWith: prefix } }, select: { key: true, value: true },
  });
  const choices = new Map<number, z.infer<typeof effectIconChoice>>();
  const ids = new Set<number>();
  for (const { key, value } of rows) {
    const id = Number(key.slice(prefix.length));
    if (key !== effectIconKey(id) || !effectId.safeParse(id).success) continue;
    const choice = readEffectIconChoice(value);
    if (!choice) continue;
    choices.set(id, choice);
    ids.add(id);
    if ("abilityId" in choice) ids.add(choice.abilityId);
  }
  if (!ids.size) return {};
  const abilities = await prisma.ability.findMany({
    where: { id: { in: [...ids] } }, select: { id: true, name: true, iconUrl: true },
  });
  const byId = new Map(abilities.map(row => [row.id, row]));
  const overrides = new Map<string, SavedOverride>();
  for (const [id, choice] of choices) {
    const target = byId.get(id);
    if (!target) continue;
    if ("symbol" in choice) {
      overrides.set(target.name, choice);
    } else {
      const url = byId.get(choice.abilityId)?.iconUrl;
      if (isOfficialEffectIcon(url)) overrides.set(target.name, { ...choice, url });
    }
  }
  return Object.fromEntries(overrides);
}

export const getEffectIconOverrides = unstable_cache(loadOverrides, [effectIconTag], {
  tags: [effectIconTag], revalidate: 300,
});
