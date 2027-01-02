import { describe, expect, it } from 'vitest';
import { parseMcocAbilityCurvesJson } from './mcocAbilityCurvesImportService';
import { parseMcocGameStatsJson } from './mcocGameStatsImportService';
import {
  parseMcocChampionTagsJson,
  parseMcocGameTagsJson,
  parseMcocHeroTiersJson,
} from './mcocGameTagsImportService';
import { ChampionImportError } from './mcocImportValidation';

describe('admin import diagnostics', () => {
  it.each([
    parseMcocAbilityCurvesJson,
    parseMcocGameStatsJson,
    parseMcocChampionTagsJson,
    parseMcocGameTagsJson,
    parseMcocHeroTiersJson,
  ])('reports broken JSON and invalid roots as validation errors for %s', parse => {
    expect(() => parse('{"private":')).toThrow(ChampionImportError);
    expect(() => parse('{"private":')).toThrow(/expected valid JSON/);
    expect(() => parse('null')).toThrow(ChampionImportError);
  });
});
