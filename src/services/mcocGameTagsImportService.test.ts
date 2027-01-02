import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  buildGenderMapFromHeroTiers,
  importMcocGameTags,
  parseMcocChampionTagsJson,
  parseMcocGameTagsJson,
  parseMcocHeroTiersJson,
} from './mcocGameTagsImportService';

function tagFixture() {
  const links = new Map([[1, [11]], [2, [22]]]);
  const tx = {
    tag: { upsert: vi.fn().mockResolvedValue({ id: 7 }) },
    champion: {
      update: vi.fn(({ where, data }) => {
        links.set(where.id, data.tags.set.map((tag: { id: number }) => tag.id));
      }),
    },
  };
  const prisma = {
    champion: {
      findMany: vi.fn().mockResolvedValue([
        { id: 1, gameId: 'a', name: 'Alpha', shortName: 'Alpha' },
        { id: 2, gameId: 'b', name: 'Beta', shortName: 'Beta' },
      ]),
    },
    $transaction: vi.fn(async work => work(tx)),
    tag: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  } as unknown as PrismaClient;
  return { prisma, links, tx };
}

describe('mcocGameTagsImportService', () => {
  it.each(['{"tags":{"hero":{}}}', '{"hero":{"tags":"male"}}', '{"hero":null}'])(
    'rejects a wrong or malformed hero tier file %s before tag replacement', async text => {
      const { prisma } = tagFixture();
      await expect(importMcocGameTags(prisma, {
        champions: { a: { id: 'a', full_name: 'Alpha', champion_tags: [] } },
        tags: { tags: {} }, heroTiers: parseMcocHeroTiersJson(text),
      }, { write: true })).rejects.toThrow(/hero_tiers.json/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('rejects invalid champion names before touching the database', async () => {
    const { prisma } = tagFixture();
    await expect(importMcocGameTags(prisma, {
      champions: parseMcocChampionTagsJson('{"bad":{"full_name":42,"champion_tags":[]}}'),
      tags: { tags: {} }, heroTiers: {},
    }, { write: true })).rejects.toThrow(/bad.*full_name/);
    expect(prisma.champion.findMany).not.toHaveBeenCalled();
  });

  it('preserves all existing links when a later champion references an unknown tag', async () => {
    const { prisma, links, tx } = tagFixture();
    await expect(importMcocGameTags(prisma, {
      champions: {
        a: { id: 'a', full_name: 'Alpha', champion_tags: ['hero'] },
        b: { id: 'b', full_name: 'Beta', champion_tags: ['hero', 'missing'] },
      },
      tags: { tags: { hero: { name: 'Hero', category_name: 'Attributes' } } },
      heroTiers: { b_t7: { tags: ['male'] } },
    }, { write: true, pruneUnusedTags: true })).rejects.toThrow(/Beta.*missing/);

    expect(links).toEqual(new Map([[1, [11]], [2, [22]]]));
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.tag.upsert).not.toHaveBeenCalled();
    expect(prisma.tag.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects an empty lookup even on a dry run before deduplication', async () => {
    const { prisma } = tagFixture();
    await expect(importMcocGameTags(prisma, {
      champions: {
        a: { id: 'a', full_name: 'Alpha', champion_tags: [] },
        variant: { id: 'variant', full_name: 'Alpha', champion_tags: ['hero'] },
      },
      tags: { tags: {} },
      heroTiers: {},
    })).rejects.toThrow(/variant.*hero/);
    expect(prisma.champion.findMany).not.toHaveBeenCalled();
  });

  it.each([
    { name: '[525306][-]', category_name: 'Attributes' },
    { name: 'Hero', category_name: ' ' },
  ])('rejects invalid referenced definitions before writing earlier rows (%o)', async entry => {
    const { prisma } = tagFixture();
    await expect(importMcocGameTags(prisma, {
      champions: {
        a: { id: 'a', full_name: 'Alpha', champion_tags: [] },
        b: { id: 'b', full_name: 'Beta', champion_tags: ['hero'] },
      },
      tags: { tags: { hero: entry } },
      heroTiers: {},
    }, { write: true })).rejects.toThrow(/Beta.*hero/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['null', '""', '[null]', '[" "]'])('rejects malformed champion_tags %s', async value => {
    const { prisma } = tagFixture();
    const champions = parseMcocChampionTagsJson(`{"a":{"id":"a","full_name":"Alpha","champion_tags":${value}}}`);
    await expect(importMcocGameTags(prisma, {
      champions, tags: { tags: {} }, heroTiers: {},
    }, { write: true })).rejects.toThrow(/Invalid champion_display/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('clears explicit empty sets and resolves decorated tags by game ID with a blank display name', async () => {
    const { prisma, links, tx } = tagFixture();
    const report = await importMcocGameTags(prisma, {
      champions: {
        a: { id: 'a', full_name: 'Alpha', champion_tags: [] },
        b: { id: 'b', full_name: '', champion_tags: ['ave_ramp'] },
      },
      tags: parseMcocGameTagsJson(JSON.stringify({
        categories: { id_ave: { name: 'Alliance Quest', tag_ids: ['ave_ramp'] } },
        tags: { ave_ramp: { name: '[525306]AQ: Ramp[-]', category_id: 'id_ave', category_name: 'Alliance Quest' } },
      })),
      heroTiers: { b_t7: { tags: ['unrelated_tier_tag'] } },
    }, { write: true });

    expect(report.updated).toBe(2);
    expect(links).toEqual(new Map([[1, []], [2, [7]]]));
    expect(tx.tag.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { name: 'AQ: Ramp', category: 'Alliance Quest' },
    }));
  });

  it('parses the three static game data files', () => {
    expect(parseMcocChampionTagsJson('{"hero":{"full_name":"HERO","champion_tags":[]}}'))
      .toHaveProperty('hero.full_name', 'HERO');
    expect(parseMcocGameTagsJson('{"tags":{"hero":{"name":"Hero","category_name":"Attributes"}}}'))
      .toHaveProperty('tags.hero.name', 'Hero');
    expect(parseMcocHeroTiersJson('{"hero_t7":{"id":"hero_t7","tags":["male"]}}'))
      .toHaveProperty('hero_t7.id', 'hero_t7');
  });

  it('rejects malformed tag files', () => {
    expect(() => parseMcocGameTagsJson('[]')).toThrow('expected a JSON object');
    expect(() => parseMcocGameTagsJson('{}')).toThrow('expected a tags object');
  });

  it('infers gender across rarity tier suffixes and resolves ties consistently', () => {
    const { genderByGameId, sourceGenderTiers } = buildGenderMapFromHeroTiers({
      hero_t7: { tags: ['male'] },
      hero_t6: { tags: ['male'] },
      heroine_t7: { size: 'female' },
      tied_t7: { tags: ['male'] },
      tied_t6: { tags: ['female'] },
    });

    expect(sourceGenderTiers).toBe(5);
    expect(genderByGameId.get('hero')).toBe('Male');
    expect(genderByGameId.get('heroine')).toBe('Female');
    expect(genderByGameId.get('tied')).toBe('Female');
  });
});
