import { getGameEffectColors, kitCategoriesByName, projectResistanceLinks, type KitResistance } from './champion-kit';

type Effect = { name: string; categories?: { name: string }[]; iconUrl?: string | null; gameGlossaryTerm?: { raw: unknown } | null };
type Link = { type: string; ability: Effect; resistances?: KitResistance[] };
export type RosterEffectOption = { id: string | number; name: string; categories?: string[]; iconUrl?: string; color?: string };
export type ProtectionOption = RosterEffectOption & { resistanceOnly?: boolean; mixedProtection?: boolean };

export function rosterKitIcons(links: Link[]) {
  const icons = new Map<string, { iconUrl?: string; color: string }>();
  const rememberIcon = (effect: Effect) => {
    const saved = icons.get(effect.name);
    const iconUrl = saved?.iconUrl ?? effect.iconUrl?.trim();
    // Fallback symbols and saved overrides still use the effect's own hue.
    if (!iconUrl && !effect.gameGlossaryTerm) return;
    const color = effect.gameGlossaryTerm ? getGameEffectColors(effect.gameGlossaryTerm.raw).color
      : saved?.color ?? getGameEffectColors(null).color;
    icons.set(effect.name, { ...(iconUrl && { iconUrl }), color });
  };
  for (const link of links) {
    rememberIcon(link.ability);
    // Read the target directly: a projected resistance may inherit omitted fields from its parent ability.
    for (const resistance of link.resistances ?? []) rememberIcon(resistance.effect);
  }
  return icons;
}

/** Pickers describe the same current projection used by the roster matcher. */
export function rosterKitOptions(links: Link[]) {
  const projected = projectResistanceLinks(links);
  const icons = rosterKitIcons(links);
  const categories = kitCategoriesByName(links);
  const names = (type: string) => new Set(projected.filter(link => link.type === type).map(link => link.ability.name));
  const immunityNames = names('IMMUNITY');
  const resistanceNames = names('RESISTANCE');
  const options = (values: Set<string>): RosterEffectOption[] => [...values].sort((a, b) => a.localeCompare(b)).map(name => ({
    id: name, name, ...icons.get(name), ...(categories.has(name) && { categories: categories.get(name) }),
  }));
  return {
    abilities: options(names('ABILITY')),
    immunities: options(new Set([...immunityNames, ...resistanceNames])).map(option => ({
      ...option, resistanceOnly: !immunityNames.has(option.name),
      ...(immunityNames.has(option.name) && resistanceNames.has(option.name) && { mixedProtection: true }),
    })),
  };
}
