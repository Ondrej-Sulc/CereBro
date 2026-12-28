import type { PlayerWithRoster } from "@cerebro/core/data/war-planning/types";

// Reject projections that add e.g. a Date to the plain roster records.
type RosterSource = PlayerWithRoster & { roster: Record<string, string | number | boolean>[] };
type PlannerPlayer = Omit<PlayerWithRoster, "roster"> & {
  roster: PlayerWithRoster["roster"] | string;
};

// Flight can send long strings as text rows, skipping its per-field reviver.
// Eight selected records exceed the 1 KiB text threshold. Smaller arrays
// stay native to avoid escaping JSON inside another JSON string.
export function encodePlannerRosters(players: RosterSource[]): PlannerPlayer[] {
  return players.map(player => player.roster.length < 8
    ? player
    : { ...player, roster: JSON.stringify(player.roster) });
}

export function decodePlannerRosters(players: PlannerPlayer[]): PlayerWithRoster[] {
  return players.map(player => ({
    ...player,
    roster: typeof player.roster === "string" ? JSON.parse(player.roster) : player.roster,
  }));
}

export type PlannerPageProps<T> = Omit<T, "players"> & { players: PlannerPlayer[] };
