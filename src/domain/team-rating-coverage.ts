import data from '../data/team-ratings/ratings.json';
import type { GameStatsFile } from '../services/mcocGameStatsImportService';
import type { McocSynergiesFile } from '../services/mcocSynergiesImportService';

const tiers: Record<string, { stats: Record<number, number[]> }> = data.tiers;
type Champion = { gameId: string | null; isPlayable: boolean; obtainable: string[] };

// The web optimizer ships a static snapshot. Flag drift during dry runs and writes,
// including partial imports that don't contain every playable tier.
export function auditTeamRatings(catalog: Champion[], incoming: GameStatsFile): string[] {
  const updates = new Map(incoming.champions.flatMap(c => c.tiers.map(t => [t.tierId, t.ranks] as const)));
  const warnings: string[] = [];
  for (const champion of catalog) {
    if (!champion.isPlayable || !champion.gameId) continue;
    for (const stars of [6, 7]) {
      const id = champion.gameId + '_t' + stars;
      const bundled = tiers[id];
      if (!champion.obtainable.includes(String(stars)) && !bundled) continue;
      if (!bundled) {
        warnings.push(id + ' missing from Strongest Team');
        continue;
      }
      const ranks = new Map(updates.get(id)?.map(r => [r.rank, r]));
      const missing: number[] = [];
      const stale: number[] = [];
      for (let rank = 1; rank < stars; rank++) {
        const saved = bundled.stats[rank];
        const fresh = ranks.get(rank);
        if (fresh?.healthRating && fresh.attackRating) {
          if (saved?.[0] !== fresh.healthRating || saved[1] !== fresh.attackRating ||
              (fresh.level != null && saved[2] !== fresh.level)) stale.push(rank);
        } else if (!saved) missing.push(rank);
      }
      if (missing.length) warnings.push(id + ' missing components at ranks ' + missing.join(', '));
      if (stale.length) warnings.push(id + ' refresh ratings at ranks ' + stale.join(', '));
    }
  }
  return warnings.sort();
}

export function auditTeamLinks(input: Pick<McocSynergiesFile, 'synergies' | 'metadata'>): string[] {
  const warnings: string[] = [];
  // Linked stat modifiers are stored in the game bundle, outside the synergy import.
  if (input.metadata.sourceSha256.toLowerCase() !== data.sourceHash)
    warnings.push('Game data changed. Rebuild Strongest Team to check linked PI modifiers.');
  const known = new Map(data.rules.map(rule => [rule.id, rule]));
  const eligible = (ids: string[]) => [...new Set(ids.filter(id => Object.hasOwn(tiers, id)))].sort();
  for (const row of input.synergies) {
    if (!row.enabled) continue;
    const owners = eligible(row.bonus_heroes);
    const partners = eligible(row.required_heroes);
    if (!owners.length || !partners.length) continue;
    const rule = known.get(row.id);
    if (!rule) {
      if (row.hero_rating_hp_modifier || row.hero_rating_attack_modifier)
        warnings.push(row.id + ' missing PI rule');
      continue;
    }
    known.delete(row.id);
    if (owners.join() !== rule.owners.join() || partners.join() !== rule.partners.join())
      warnings.push(row.id + ' changed owners or partners');
  }
  if (known.size) warnings.push(known.size + ' bundled PI rules absent from the active snapshot, including ' +
    [...known.keys()].slice(0, 5).join(', '));
  return warnings;
}
