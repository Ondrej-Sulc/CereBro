import type { GlossaryCatalog } from '@/lib/data/effect-glossary';
import { GlossaryCategoryPicker } from './glossary-category-picker';

const groups = {
  Counters: ['Auto-block', 'Evade', 'Miss', 'Death', 'Unblockable', 'Unstoppable'],
  Opponent: ['Buff control', 'Power control', 'Regeneration control', 'Ability accuracy reduction'],
  Self: ['Debuff control', 'Power control', 'Regeneration'],
  Other: [],
} as const;
type Group = keyof typeof groups;

export type CategoryChoice = {
  id: number | null;
  name: string;
  title: string;
  label: string;
  count: number;
  examples: GlossaryCatalog['allExamples'];
};

function presentCategory(name: string): { group: Group | null; label: string } {
  if (/^damage over time( \(dot\))?$/i.test(name)) return { group: null, label: 'Damage over time' };
  const suffix = name.match(/ (counters|\(opponent\)|\(self\))$/i)?.[1].toLowerCase();
  const group = suffix === 'counters' ? 'Counters' : suffix === '(self)' ? 'Self'
    : suffix === '(opponent)' || /^ability accuracy reduction$/i.test(name) ? 'Opponent' : 'Other';
  const base = suffix ? name.slice(0, -suffix.length - 1) : name;
  const label = group === 'Counters' && /^evasion$/i.test(base) ? 'Evade' : base;
  return { group, label: groups[group].find(item => item.toLowerCase() === label.toLowerCase()) ?? label };
}

export function GlossaryCategories({ categories, filters, catalogTotal, allExamples }:
  Pick<GlossaryCatalog, 'categories' | 'filters' | 'catalogTotal' | 'allExamples'>) {
  const pinned: CategoryChoice[] = [
    { id: null, name: 'All effects', title: 'All effects', label: 'All effects', count: catalogTotal, examples: allExamples },
  ];
  const byGroup: Record<Group, CategoryChoice[]> = { Counters: [], Opponent: [], Self: [], Other: [] };
  for (const { id, name, _count, examples } of categories) {
    const { group, label } = presentCategory(name);
    const title = group === 'Counters' ? `${label} counters`
      : group === 'Opponent' || group === 'Self' ? `${group} · ${label}` : label;
    const items = group ? byGroup[group] : pinned;
    items.push({ id, name, label, title, count: _count.abilities, examples });
  }
  const sections = (Object.keys(groups) as Group[]).filter(group => byGroup[group].length).map(group => {
    const order: readonly string[] = groups[group];
    const rank = (choice: CategoryChoice) => order.includes(choice.label) ? order.indexOf(choice.label) : order.length;
    return { group, items: byGroup[group].sort((a, b) => rank(a) - rank(b)) };
  });
  return <GlossaryCategoryPicker filters={filters} pinned={pinned} sections={sections}/>;
}
