import { describe, expect, it } from 'vitest';
import { auditTeamRatings, auditTeamLinks } from './team-rating-coverage';
import data from '../data/team-ratings/ratings.json';
import type { McocSynergiesFile } from '../services/mcocSynergiesImportService';

describe('Strongest Team import checks', () => {
  const playable = (gameId: string) => ({ gameId, isPlayable: true, obtainable: ['7'] });
  it('flags missing variants and new component data even for a partial import', () => {
    const catalog = [playable('new'), playable('hercules'), playable('isophyne'),
      { ...playable('npc'), isPlayable: false }];
    const warnings = auditTeamRatings(catalog, { champions: ['hercules', 'isophyne'].map(gameId => ({
      gameId, gameFullName: gameId, gameShortName: gameId,
      tiers: [{ tierId: gameId + '_t7', ranks: [
        { rank: 1, challengeRating: 1 },
        { rank: 4, challengeRating: 1, healthRating: 11152, attackRating: 13805 },
        { rank: 5, challengeRating: 1, healthRating: 1, attackRating: 2 },
      ] }],
    })) });
    expect(warnings).toContain('new_t7 missing from Strongest Team');
    expect(warnings).toContain('isophyne_t7 missing components at ranks 1, 2, 3, 6');
    expect(warnings).toContain('isophyne_t7 refresh ratings at ranks 4, 5');
    expect(warnings.filter(w => !w.startsWith('isophyne') && !w.startsWith('new')))
      .toEqual(['hercules_t7 refresh ratings at ranks 5']);
  });
  it('checks both sides of each PI link, ignoring lower rarities', () => {
    const snapshot = {
      metadata: { sourceSha256: data.sourceHash, schemaVersion: '1' },
      synergies: data.rules.map(r => ({
        id: r.id, enabled: true, bonus_heroes: [...r.owners, 'other_leg'], required_heroes: [...r.partners],
      })),
    } as McocSynergiesFile;
    expect(auditTeamLinks(snapshot)).toEqual([]);
    snapshot.metadata.sourceSha256 = '0'.repeat(64);
    snapshot.synergies.find(s => s.id === 'wpnx_lab')!.bonus_heroes.shift();
    snapshot.synergies.find(s => s.id === 'iphyne_02')!.required_heroes.pop();
    expect(auditTeamLinks(snapshot)).toEqual(expect.arrayContaining([
      expect.stringContaining('Game data changed'), 'wpnx_lab changed owners or partners',
      'iphyne_02 changed owners or partners',
    ]));
  });
});
