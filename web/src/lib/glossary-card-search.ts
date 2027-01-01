import type { GlossaryCard } from './data/glossary-card';
import type { GlossaryGroup } from './effect-glossary';

const normalized = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function searchGlossaryCards(groups: Record<GlossaryGroup, GlossaryCard[]>, query: string, exact = false) {
  const term = normalized(query);
  if (!term) return groups;
  const matches = (card: GlossaryCard) => exact
    ? card.name === query
    : normalized(card.name).includes(term) || card.partners.some(partner => normalized(partner.name).includes(term));
  return {
    ABILITY: groups.ABILITY.filter(matches),
    IMMUNITY: groups.IMMUNITY.filter(matches),
    RESISTANCE: groups.RESISTANCE.filter(matches),
  };
}
