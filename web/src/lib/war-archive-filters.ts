export const ARCHIVE_LIMIT = 50;

export interface ArchiveFilters {
  q: string;
  attacker: string;
  defender: string;
  node: string;
  hasVideo: boolean;
  map: "STANDARD" | "BIG_THING";
  outcome: "" | "solo" | "deaths";
  season: string[];
  war: string;
  tier: string;
  battlegroup: string;
  player: string;
  alliance: string;
}

export const defaultAdvanced = {
  map: "STANDARD", outcome: "", season: [], war: "", tier: "", battlegroup: "", player: "", alliance: "",
} satisfies Partial<ArchiveFilters>;

export const defaultFilters: ArchiveFilters = {
  q: "", attacker: "", defender: "", node: "", hasVideo: false, ...defaultAdvanced,
};

type PageParams = Record<string, string | string[] | undefined>;

export function parseArchiveFilters(params: URLSearchParams | PageParams): ArchiveFilters {
  function all(key: string) {
    if (params instanceof URLSearchParams) return params.getAll(key);
    const value = params[key];
    return Array.isArray(value) ? value : value ? [value] : [];
  }
  const first = (key: string) => all(key)[0] || "";
  const number = (value: string, min = 1) =>
    /^\d+$/.test(value) && Number(value) >= min && Number(value) <= 2147483647 ? String(Number(value)) : "";
  const outcome = first("outcome");
  return {
    q: first("q"), attacker: first("attacker"), defender: first("defender"),
    node: number(first("node")), hasVideo: first("hasVideo") === "true",
    map: first("map") === "BIG_THING" ? "BIG_THING" : "STANDARD",
    outcome: outcome === "solo" || outcome === "deaths" ? outcome : "",
    season: [...new Set(all("season").map(s => number(s, 0)).filter(Boolean))],
    war: number(first("war"), 0), tier: number(first("tier")),
    battlegroup: number(first("battlegroup"), 0),
    player: first("player"), alliance: first("alliance"),
  };
}

export function archiveQuery(filters: ArchiveFilters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value && value !== defaultFilters[key as keyof ArchiveFilters]) {
      params.set(key, String(value));
    }
  }
  return params.toString();
}
