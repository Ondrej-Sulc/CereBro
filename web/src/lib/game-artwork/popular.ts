// Best-effort per-worker ranking. Only names from the reviewed manifest enter
// the buckets. Neither free-form searches nor visitor identifiers are stored.
type Day = { day: number; counts: Map<string, number> };
export function artworkPopularity() {
  const days: Day[] = [];
  function recent(now: number) {
    const day = Math.floor(now / 86_400_000);
    while (days.length && days[0].day <= day - 7) days.shift();
    return day;
  }
  return {
    record(name: string, now = Date.now()) {
      const day = recent(now);
      if (days.at(-1)?.day !== day) days.push({ day, counts: new Map() });
      const { counts } = days[days.length - 1];
      counts.set(name, (counts.get(name) ?? 0) + 1);
    },
    top(now = Date.now()) {
      recent(now);
      const totals = new Map<string, number>();
      for (const { counts } of days) {
        for (const [name, count] of counts) totals.set(name, (totals.get(name) ?? 0) + count);
      }
      return [...totals].filter(([, count]) => count >= 5)
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .slice(0, 5).map(([name]) => name);
    },
  };
}

// The page and image route may be loaded from separate Next.js bundles.
const worker = globalThis as typeof globalThis & { artworkSearches?: ReturnType<typeof artworkPopularity> };
export const popularArtwork = worker.artworkSearches ??= artworkPopularity();
