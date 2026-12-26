import type { ArtworkCard, ArtworkSearch } from "./contract";

export type CatalogItem = {
  id: string; name: string; family: string; width: number; height: number; bytes: number;
  // The original catalog contained only transparent PNGs. Store exceptions in the manifest.
  format?: string; transparent?: boolean;
  part?: string;
};

export const creatorParts: Record<string, string> = {
  platforms: "Platforms", effects: "Effects", frames: "Frames", decor: "UI elements", backgrounds: "Backgrounds",
};

export const collections: Record<string, string> = {
  creator: "Creator assets",
  portraits: "Portraits", renders: "Champion renders", avatars: "Profile pictures",
  backgrounds: "Backgrounds", posters: "Event posters", banners: "Banners", story: "Story panels",
  videos: "Video thumbnails", relics: "Relics", crystals: "Crystals", shards: "Crystal shards", classes: "Class icons",
  resources: "Resources", rankup: "Rank-up materials", potions: "Potions & revives", chests: "Chests",
  icons: "Game icons", badges: "Badges", frames: "Frames", quests: "Quest art", scenery: "Map scenery", guides: "Tutorials",
};

export function catalogCard(item: CatalogItem): ArtworkCard & CatalogItem {
  return { ...item, families: [item.family], format: item.format ?? "PNG",
    transparent: item.transparent ?? (item.format !== "JPEG"), aliasCount: 0, kind: "loose" };
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\bdr\b/g, "doctor")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const collectionTerms: Record<string, string> = {
  renders: "full body cutout prize art",
  portraits: "avatar profile",
  avatars: "avatars pfp",
  backgrounds: "wallpapers backdrops",
  guides: "guides",
};

export function prepareCatalog(items: CatalogItem[]) {
  const families = Object.entries(collections).map(([id, label]) => ({
    id, label, count: items.filter(item => item.family === id).length,
  })).filter(family => family.count);
  const cards = items.map(item => {
    const name = normalize(item.name);
    const initials = name.split(" ").map(word => word[0]).join("");
    const alias = item.family === "rankup" ? name.replace(/tier (\d) alpha catalyst/, "t$1a") : collectionTerms[item.family];
    const text = normalize([name, collections[item.family], item.part && creatorParts[item.part], alias, initials.length >= 3 ? initials : ""].join(" "));
    return { card: catalogCard(item), name, text, packed: name.replaceAll(" ", "") };
  });
  const collator = new Intl.Collator("en", { numeric: true });
  cards.sort((a, b) => collator.compare(a.name, b.name));
  const byId = new Map(cards.map(({ card }) => [card.id, card]));
  function search(query: string, saved: string[], extra: ArtworkCard[] = []): ArtworkSearch {
    const params = new URLSearchParams(query);
    const raw = params.get("q")?.trim() || "";
    const q = normalize(raw);
    const terms = q.split(" ");
    const minWidth = Number(params.get("minWidth")), minHeight = Number(params.get("minHeight"));
    const maxWidth = Number(params.get("maxWidth") || 32768), maxHeight = Number(params.get("maxHeight") || 32768);
    const family = params.get("family");
    const part = family === "creator" ? params.get("part") : null;
    const background = params.get("background");
    const format = params.get("format");
    const favorites = new Set(saved);
    const privateCards = extra.map(card => {
      const name = normalize(card.displayName || card.name);
      const text = normalize([name, card.name, card.kind, ...(card.families ?? [])].join(" "));
      return { card: { ...card, family: undefined, part: undefined }, name, text, packed: name.replaceAll(" ", "") };
    });
    const candidates = family === "saved" && extra.length ? [...cards, ...privateCards] : cards;
    const filtered = candidates.filter(({ card, text, packed }) => {
      // Modular pieces are opt-in. Favorites can mix both collections.
      if (!family && card.family === "creator") return false;
      if (part && card.part !== part) return false;
      if (family === "saved" ? !favorites.has(card.id) : family && !card.families?.includes(family)) return false;
      if ((background === "transparent" && !card.transparent) || (background === "opaque" && card.transparent)) return false;
      if (format && card.format !== format) return false;
      if (raw && (!q || !terms.every(term => text.includes(term) || packed.includes(term)))) return false;
      return card.width >= minWidth && card.height >= minHeight && card.width <= maxWidth && card.height <= maxHeight;
    });
    const priority = (name: string) => name === q ? 2 : name.startsWith(q) ? 1 : 0;
    if (extra.length) filtered.sort((a, b) => collator.compare(a.name, b.name));
    if (q) filtered.sort((a, b) => priority(b.name) - priority(a.name));
    const pageSize = 48;
    const page = Math.max(1, Math.min(Math.ceil(filtered.length / pageSize), Math.floor(Number(params.get("page"))) || 1));
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize).map(row => row.card),
      total: filtered.length, libraryTotal: items.length, page, pageSize, sources: [], categories: [],
      families: [{ id: "saved", label: "Favorites", count: saved.filter(id => byId.has(id)).length }, ...families],
    };
  }
  return { byId, search, families };
}
