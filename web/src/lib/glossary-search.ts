/** Public effect metadata shared by catalog results and autocomplete. */
export type GlossarySearchOption = {
  id: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  color: string;
  secondaryColor: string;
  categories: { id: number; name: string }[];
  searchText?: string;
};

const plurals = new Set(['effects', 'buffs', 'debuffs', 'passives', 'charges', 'stacks', 'counters', 'reductions', 'resistances', 'bleeds', 'poisons', 'incinerates', 'shocks', 'ruptures']);
function normalizedWords(value: string | null | undefined) {
  if (!value) return [];
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('en')
    .replace(/\barmour\b/g, 'armor')
    // Search spelling only: this does not classify an effect as an immunity.
    .replace(/\bimmun(?:e|ity|ities)\b/g, 'immun')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .split(' ').map(word => plurals.has(word) ? word.slice(0, -1) : word);
}
const matches = (words: string[], terms: string[]) => terms.every(term => /^\d+$/.test(term)
  ? words.includes(term) : words.some(word => word.startsWith(term)));

type PreparedOption = { name: string; nameWords: string[]; allWords?: string[] };

function prepareName(option: GlossarySearchOption): PreparedOption {
  const nameWords = normalizedWords(option.name);
  return { name: nameWords.join(' '), nameWords };
}

/** Reuse words across keystrokes for one immutable options array. Empty queries never prepare rows. */
export function createGlossarySearch(options: readonly GlossarySearchOption[]) {
  const prepared: PreparedOption[] = [];
  return (query: string, limit = 7) => rank(options, query, limit, prepared);
}

/** One-shot catalog searches don't retain prepared words. */
export function rankGlossarySearchOptions(options: readonly GlossarySearchOption[], query: string, limit = 7): GlossarySearchOption[] {
  return rank(options, query, limit);
}

/** Name matches lead; all query terms must occur in public name/definition text. */
function rank(options: readonly GlossarySearchOption[], query: string, limit: number, prepared?: PreparedOption[]) {
  const terms = normalizedWords(query);
  const normalized = terms.join(' ');
  if (!normalized || !Number.isSafeInteger(limit) || limit <= 0) return [];
  const results: { option: GlossarySearchOption; name: string; rank: number }[] = [];
  options.forEach((option, index) => {
    const row = prepared ? (prepared[index] ??= prepareName(option)) : prepareName(option);
    const { name, nameWords } = row;
    const nameMatch = matches(nameWords, terms);
    if (!nameMatch) {
      row.allWords ??= nameWords.concat(normalizedWords(option.description), normalizedWords(option.searchText));
      if (!matches(row.allWords, terms)) return;
    }
    const rank = name === normalized ? 0 : name.startsWith(normalized) ? 1 : nameMatch ? 2 : 3;
    results.push({ option, name, rank });
  });
  return results.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name, 'en') || a.option.id - b.option.id)
    .slice(0, limit).map(row => row.option);
}
