import type { loadRosterCollection } from "@/lib/data/roster-collection";

type Collection = Awaited<ReturnType<typeof loadRosterCollection>>;
type Link = Collection["allChampions"][number]["abilities"][number];
export type RosterSnapshot = Collection | { version: number; json: string };

// Keep the loader's shared objects by reference, including partners whose
// images can be much larger than the link itself. Tables are request-local.
function table<T>() {
  const indexes = new Map<T, number>();
  const values: T[] = [];
  function index(value: T) {
    const found = indexes.get(value);
    if (found !== undefined) return found;
    const next = values.length;
    indexes.set(value, next);
    values.push(value);
    return next;
  }
  return { index, values };
}

function pack({ allChampions, roster, ...options }: Collection) {
  const effects = table<Link["ability"]>();
  const partners = table<Link["synergyChampions"][number]>();
  const types = table<Link["type"]>();
  const sources = table<Link["source"]>();
  const forms = table<Link["effectForm"]>();
  const directions = table<Link["effectDirection"]>();

  // Named columns avoid repeating the same keys thousands of times. Each
  // column follows the original link order, including repeated effects.
  function columns(abilities: readonly Link[]) {
    return {
      id: abilities.map(a => a.id),
      type: abilities.map(a => types.index(a.type)),
      source: abilities.map(a => sources.index(a.source)),
      effectForm: abilities.map(a => forms.index(a.effectForm)),
      effectDirection: abilities.map(a => directions.index(a.effectDirection)),
      ability: abilities.map(a => effects.index(a.ability)),
      synergyChampions: abilities.map(a => a.synergyChampions.length ? a.synergyChampions.map(partners.index) : null),
      resistances: abilities.map(a => a.resistances?.length ? a.resistances : null),
    } satisfies Record<keyof Link, unknown>;
  }
  const champions = allChampions.map(({ abilities, ...champion }) => ({
    ...champion,
    // The catalog and roster types intersect two arrays. Each link has both projections.
    abilities: columns(abilities as Link[]),
  }));
  return {
    champions, options,
    roster: roster.map(entry => ({ ...entry, champion: undefined })),
    effects: effects.values, partners: partners.values, types: types.values,
    sources: sources.values, forms: forms.values, directions: directions.values,
  };
}

// Flight handles long text as a single row without its per-property reviver.
// Keep tiny catalogs native to avoid embedding short JSON in another string.
export function encodeRosterCollection(data: Collection): RosterSnapshot {
  return data.allChampions.length < 8 ? data : { version: 1, json: JSON.stringify(pack(data)) };
}

export function decodeRosterCollection(value: RosterSnapshot): Collection {
  if ("allChampions" in value) return value;
  if (value.version !== 1) throw new Error("Roster data from an older or newer deployment. Reload the page.");
  const data: ReturnType<typeof pack> = JSON.parse(value.json);

  // Only these Prisma timestamps are dates. Glossary and image JSON can
  // contain arbitrary strings, including ISO timestamps.
  const allChampions = data.champions.map(({ abilities: links, ...champion }) => ({
    ...champion,
    createdAt: new Date(champion.createdAt),
    updatedAt: new Date(champion.updatedAt),
    releaseDate: champion.releaseDate === null ? null : new Date(champion.releaseDate),
    abilities: links.id.map((id, i) => ({
      id,
      type: data.types[links.type[i]],
      source: data.sources[links.source[i]],
      effectForm: data.forms[links.effectForm[i]],
      effectDirection: data.directions[links.effectDirection[i]],
      ability: data.effects[links.ability[i]],
      synergyChampions: links.synergyChampions[i]?.map(index => data.partners[index]) ?? [],
      resistances: links.resistances[i] ?? [],
    })),
  }));
  const byId = new Map(allChampions.map(c => [c.id, c]));
  const roster = data.roster.map(entry => {
    const champion = byId.get(entry.championId);
    if (!champion) throw new Error(`Missing champion ${entry.championId} in roster catalog`);
    return { ...entry, createdAt: new Date(entry.createdAt), updatedAt: new Date(entry.updatedAt), champion };
  });
  return { roster, allChampions, ...data.options };
}
