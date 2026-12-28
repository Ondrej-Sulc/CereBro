import { describe, expect, it, vi } from "vitest";
import {
  allianceMemberFilterMatches,
  buildAllianceSearchBaseWhere,
  buildNonGlobalAllianceWhere,
  buildPlayerSearchOrderBy,
  buildPlayerSearchWhere,
  directorySearchHref,
  getDirectorySearchView,
  normalizeAllianceSearch,
  normalizeDirectoryTab,
  normalizePlayerSearch,
  paginate,
  rankAllianceDirectoryMatch,
  rankPlayerDirectoryMatch,
  sortDirectoryMatches,
} from "./directory-search";

describe("directory search", () => {
  it("opens the landing on a bare link, grouped results on a new query, and scoped results on legacy links", () => {
    expect(getDirectorySearchView({})).toBe("landing");
    expect(getDirectorySearchView({ tab: "all", q: " " })).toBe("landing");
    expect(getDirectorySearchView({ q: "Nova" })).toBe("all");
    expect(getDirectorySearchView({ tab: "players" })).toBe("players");
    expect(getDirectorySearchView({ playerRoster: "with" })).toBe("players");
    expect(getDirectorySearchView({ tab: "alliances", allianceQuery: "Nova" })).toBe("alliances");
    expect(getDirectorySearchView({ allianceQuery: "Nova" })).toBe("alliances");
  });

  it("carries a shared term to focused results while honoring explicit sort and legacy queries", () => {
    expect(directorySearchHref("  Nova & Co  ")).toBe("/search?q=Nova+%26+Co");
    expect(directorySearchHref("Nova", "alliances")).toBe("/search?q=Nova&tab=alliances");
    expect(directorySearchHref("", "players")).toBe("/search?tab=players");
    expect(normalizePlayerSearch({ q: "Nova", playerQuery: "Doom" })).toMatchObject({ query: "Nova", sort: "match" });
    expect(normalizePlayerSearch({ q: "Nova", playerSort: "prestige", playerOrder: "desc" })).toMatchObject({ query: "Nova", sort: "prestige", order: "desc" });
    expect(normalizeAllianceSearch({ allianceQuery: "NOVA" })).toMatchObject({ query: "NOVA", sort: "match" });
  });

  it("normalizes invalid params to defaults", () => {
    expect(normalizeDirectoryTab({ tab: "bad" })).toBe("players");

    expect(normalizePlayerSearch({
      playerRoster: "bad",
      playerBattlegroup: "9",
      playerSort: "bad",
      playerOrder: "sideways",
      playerPage: "-5",
    })).toMatchObject({
      roster: "all",
      battlegroup: "all",
      sort: "name",
      order: "asc",
      page: 1,
    });

    expect(normalizeAllianceSearch({
      allianceMembers: "bad",
      allianceAccess: "bad",
      allianceSort: "bad",
      allianceOrder: "sideways",
      alliancePage: "nope",
    })).toMatchObject({
      members: "all",
      access: "all",
      sort: "name",
      order: "asc",
      page: 1,
    });
  });

  it("builds player name, alliance, roster, and battlegroup filters", () => {
    const where = buildPlayerSearchWhere(normalizePlayerSearch({
      playerQuery: "doom",
      playerAllianceQuery: "xmn",
      playerRoster: "with",
      playerBattlegroup: "2",
    }));

    expect(where).toEqual({
      AND: [
        { ingameName: { contains: "doom", mode: "insensitive" } },
        {
          alliance: {
            is: {
              OR: [
                { name: { contains: "xmn", mode: "insensitive" } },
                { tag: { contains: "xmn", mode: "insensitive" } },
              ],
            },
          },
        },
        { roster: { some: {} } },
        { battlegroup: 2 },
      ],
    });
  });

  it("supports players without roster and unassigned battlegroup", () => {
    expect(buildPlayerSearchWhere(normalizePlayerSearch({
      playerRoster: "without",
      playerBattlegroup: "none",
    }))).toEqual({
      AND: [
        { roster: { none: {} } },
        { battlegroup: null },
      ],
    });
  });

  it("builds player sort order", () => {
    expect(buildPlayerSearchOrderBy(normalizePlayerSearch({
      playerSort: "prestige",
      playerOrder: "desc",
    }))).toEqual({ championPrestige: { sort: "desc", nulls: "last" } });

    expect(buildPlayerSearchOrderBy(normalizePlayerSearch({
      playerSort: "roster",
      playerOrder: "desc",
    }))).toEqual({ roster: { _count: "desc" } });
  });

  it("builds alliance visibility, query, and invite-only filters", () => {
    expect(buildAllianceSearchBaseWhere(normalizeAllianceSearch({
      allianceQuery: "xmn",
      allianceAccess: "invite-only",
    }))).toEqual({
      AND: [
        { members: { some: {} } },
        buildNonGlobalAllianceWhere(),
        {
          OR: [
            { name: { contains: "xmn", mode: "insensitive" } },
            { tag: { contains: "xmn", mode: "insensitive" } },
          ],
        },
        { inviteOnly: true },
      ],
    });
  });

  it("allows alliances with no tag while excluding GLOBAL infrastructure records", () => {
    expect(buildNonGlobalAllianceWhere()).toEqual({
      AND: [
        { NOT: { name: { equals: "GLOBAL", mode: "insensitive" } } },
        {
          OR: [
            { tag: null },
            { NOT: { tag: { equals: "GLOBAL", mode: "insensitive" } } },
          ],
        },
      ],
    });
  });

  it("matches alliance member buckets", () => {
    expect(allianceMemberFilterMatches(10, "1-10")).toBe(true);
    expect(allianceMemberFilterMatches(11, "1-10")).toBe(false);
    expect(allianceMemberFilterMatches(11, "11-30")).toBe(true);
    expect(allianceMemberFilterMatches(31, "31-plus")).toBe(true);
  });

  it("paginates arrays with one-indexed pages", () => {
    expect(paginate([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
  });

  it("ranks each player once and preserves default-locale name ties across pages", () => {
    const players = ["Nova Z", "Nova Å", "Nova E", "Nova É", "nova e", "Nova"].map((ingameName, id) => ({
      id, query: "nova", ingameName, rosterCount: 10, championPrestige: null,
    }));
    const expected = [...players].sort((a, b) =>
      rankPlayerDirectoryMatch(a) - rankPlayerDirectoryMatch(b) ||
      a.ingameName.localeCompare(b.ingameName, undefined, { sensitivity: "base" }),
    );
    const rank = vi.fn(rankPlayerDirectoryMatch);
    const sorted = sortDirectoryMatches(players, rank, player => player.ingameName);

    expect(rank).toHaveBeenCalledTimes(players.length);
    expect(sorted).toEqual(expected);
    expect(paginate(sorted, 2, 3)).toEqual(expected.slice(3));
  });

  it("ranks filtered alliances by match before name and retains tied rows", () => {
    const alliances = [
      { name: "Nova Z", tag: null },
      { name: "Zeta", tag: "NOVA" },
      { name: "Nova A", tag: null },
      { name: "Nova A", tag: null },
    ].map((row, id) => ({ ...row, id, query: "nova", memberCount: 12, inviteOnly: false }));
    const rank = vi.fn(rankAllianceDirectoryMatch);
    const sorted = sortDirectoryMatches(alliances, rank, alliance => alliance.name);

    expect(rank).toHaveBeenCalledTimes(alliances.length);
    expect(sorted.map(alliance => alliance.id)).toEqual([1, 2, 3, 0]);
  });

  it("ranks player name matches by exactness before profile strength", () => {
    const exactMatch = rankPlayerDirectoryMatch({
      query: "doom",
      ingameName: "Doom",
      rosterCount: 1,
      championPrestige: 100,
    });
    const containsMatch = rankPlayerDirectoryMatch({
      query: "doom",
      ingameName: "The Doom Lord",
      rosterCount: 300,
      championPrestige: 100_000,
    });

    expect(exactMatch).toBeLessThan(containsMatch);
  });

  it("uses roster and prestige as player tie-breakers", () => {
    const strongProfile = rankPlayerDirectoryMatch({
      query: "doom",
      ingameName: "Doom Jr",
      allianceName: "Battle Realm",
      rosterCount: 150,
      championPrestige: 25_000,
    });
    const thinProfile = rankPlayerDirectoryMatch({
      query: "doom",
      ingameName: "Doom Sr",
      rosterCount: 0,
      championPrestige: null,
    });

    expect(strongProfile).toBeLessThan(thinProfile);
  });

  it("ranks alliance tag matches and open populated alliances higher", () => {
    const tagMatch = rankAllianceDirectoryMatch({
      query: "xmn",
      name: "X-Men",
      tag: "XMN",
      memberCount: 30,
      inviteOnly: false,
    });
    const nameContainsMatch = rankAllianceDirectoryMatch({
      query: "xmn",
      name: "Team XMN",
      tag: null,
      memberCount: 30,
      inviteOnly: false,
    });
    const inviteOnlyMatch = rankAllianceDirectoryMatch({
      query: "xmn",
      name: "X-Men",
      tag: "XMN",
      memberCount: 1,
      inviteOnly: true,
    });

    expect(tagMatch).toBeLessThan(nameContainsMatch);
    expect(tagMatch).toBeLessThan(inviteOnlyMatch);
  });
});
