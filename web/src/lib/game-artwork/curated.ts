import type { ArtworkCard, ArtworkSearch } from "./contract";

export type CatalogItem = {
  id: string; name: string; family: string; width: number; height: number; bytes: number;
};

export const collections: Record<string, string> = {
  portraits: "Portraits", renders: "Champion renders", crystals: "Crystals", classes: "Class icons",
  resources: "Resources", rankup: "Rank-up materials", potions: "Potions & revives",
};

export function catalogCard(item: CatalogItem): ArtworkCard & CatalogItem {
  return { ...item, families: [item.family], format: "PNG", transparent: true, aliasCount: 0, kind: "loose" };
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\bdr\b/g, "doctor")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function prepareCatalog(items: CatalogItem[]) {
  const families = Object.entries(collections).map(([id, label]) => ({
    id, label, count: items.filter(item => item.family === id).length,
  })).filter(family => family.count);
  const cards = items.map(item => {
    const name = normalize(item.name);
    const initials = name.split(" ").map(word => word[0]).join("");
    const alias = item.family === "renders" ? "full body cutout prize art" :
      item.family === "portraits" ? "avatar profile" : item.family === "rankup" ? name.replace(/tier (\d) alpha catalyst/, "t$1a") : "";
    const text = normalize([name, collections[item.family], alias, initials.length >= 3 ? initials : ""].join(" "));
    return { card: catalogCard(item), name, text, packed: name.replaceAll(" ", "") };
  });
  const collator = new Intl.Collator("en", { numeric: true });
  cards.sort((a, b) => collator.compare(a.name, b.name));
  const byId = new Map(cards.map(({ card }) => [card.id, card]));
  function search(query: string, saved: string[]): ArtworkSearch {
    const params = new URLSearchParams(query);
    const raw = params.get("q")?.trim() || "";
    const q = normalize(raw);
    const terms = q.split(" ");
    const minWidth = Number(params.get("minWidth")), minHeight = Number(params.get("minHeight"));
    const maxWidth = Number(params.get("maxWidth") || 32768), maxHeight = Number(params.get("maxHeight") || 32768);
    const family = params.get("family");
    const favorites = new Set(saved);
    const filtered = cards.filter(({ card, text, packed }) => {
      if (family === "saved" ? !favorites.has(card.id) : family && !card.families?.includes(family)) return false;
      if (raw && (!q || !terms.every(term => text.includes(term) || packed.includes(term)))) return false;
      return card.width >= minWidth && card.height >= minHeight && card.width <= maxWidth && card.height <= maxHeight;
    });
    const priority = (name: string) => name === q ? 2 : name.startsWith(q) ? 1 : 0;
    if (q) filtered.sort((a, b) => priority(b.name) - priority(a.name));
    const pageSize = 48;
    const page = Math.max(1, Math.min(Math.ceil(filtered.length / pageSize), Math.floor(Number(params.get("page"))) || 1));
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize).map(row => row.card),
      total: filtered.length, libraryTotal: items.length, page, pageSize, sources: [], categories: [],
      families: [{ id: "saved", label: "Favorites", count: saved.filter(id => byId.has(id)).length }, ...families],
    };
  }
  return { byId, search };
}
