import type { CounterStats } from "@/lib/explorer-planning/guide-types";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { pickCandidates, type CopyFilter, type PickSource, type PickCandidate, type PickKind } from "./pick-candidates";
import type { Planner } from "./use-run-planner";

type CounterEvidence = {
  recommended:boolean;
  featured:boolean;
  players?:number;
  conditional?:boolean;
};
export type CounterRow = PickCandidate & CounterEvidence;

const empty:CounterEvidence = {recommended:false,featured:false};

// One row per champion, even if a player tried several copies. Missing counts
// are deliberately absent. They cannot establish zero usage.
function fightEvidence(recommended:number[], stats?:CounterStats) {
  const byChampion = new Map<number,CounterEvidence>();
  for (const id of recommended) byChampion.set(id,{...empty,recommended:true});
  for (const id of stats?.featuredIds ?? []) {
    byChampion.set(id,{...(byChampion.get(id) ?? empty),featured:true});
  }
  const total = stats?.playerCount;
  if (total && total >= 3) {
    for (const {championId,playerCount} of stats?.picks ?? []) {
      if (playerCount >= 3 && playerCount <= total) {
        byChampion.set(championId,{...(byChampion.get(championId) ?? empty),players:playerCount});
      }
    }
  }
  return {byChampion,total,classicSnapshotAt:stats?.classicSnapshotAt};
}

export function evidenceFor(planner:Planner,kind:PickKind) {
  const id = kind === "counter" && planner.focused?.id;
  return id ? fightEvidence(planner.guidance.get(id)?.counterIds ?? [],planner.counterStats?.[id]) : fightEvidence([]);
}

function priority(row:CounterRow) {
  if (!row.hasEligible) return 4;
  if (row.owned) return Number(!row.copies.some(copy => copy.owned && !copy.error && !copy.outside));
  return 2 + Number(row.outside);
}

function byRoster(a:CounterRow,b:CounterRow) {
  const first = a.copies.find(copy => copy.owned && !copy.error);
  const second = b.copies.find(copy => copy.owned && !copy.error);
  return (second?.stars ?? 0)-(first?.stars ?? 0) || (second?.rank ?? 0)-(first?.rank ?? 0);
}

function byEvidence(a:CounterRow,b:CounterRow) {
  return Number(b.recommended)-Number(a.recommended) || Number(b.featured)-Number(a.featured)
    || (b.players ?? 0)-(a.players ?? 0);
}

type Evidence = ReturnType<typeof fightEvidence>;

function addEvidence(candidates:PickCandidate[],byChampion:Evidence["byChampion"]):CounterRow[] {
  return candidates.map(candidate => ({...candidate,...(byChampion.get(candidate.champion.id) ?? empty)}));
}

// Preserve guide order on ties and keep the public order independent of
// the private roster. A counter appears once, carrying all of its sources.
export function counterGroups(planner:Planner,champions:ReadonlyMap<number,RunChampion>) {
  const {draft,advice,limit,readOnly} = planner;
  const {byChampion,total,classicSnapshotAt} = evidenceFor(planner,"counter");
  const pool = [...byChampion.keys()].flatMap(id => {
    const champion = champions.get(id);
    return champion ? [readOnly ? {...champion,owned:[]} : champion] : [];
  });
  const namedCount = pool.length;
  const roster = readOnly ? [] : planner.champions.filter(c => c.owned.length);
  pool.push(...roster.filter(c => !byChampion.has(c.id)));
  const {candidates} = pickCandidates(pool,draft,"counter",limit,advice,{route:planner});
  const rows = addEvidence(candidates,byChampion);
  const named = rows.slice(0,namedCount);
  const alternatives = rows.slice(named.length).filter(row => row.owned)
    .sort((a,b) => priority(a)-priority(b) || byRoster(a,b));
  const compare = (a:CounterRow,b:CounterRow) => (readOnly ? 0 : priority(a)-priority(b)) || byEvidence(a,b);
  named.sort(compare);
  return {
    named, total, classicSnapshotAt, hasRoster:roster.length > 0, owned:rows.filter(row => row.owned).length,
    recommended:named.filter(row => row.recommended),
    featured:named.filter(row => !row.recommended && row.featured),
    popular:named.filter(row => !row.recommended && !row.featured && row.players)
      .sort((a,b) => (b.players ?? 0)-(a.players ?? 0)),
    alternatives,
  };
}

export function pickerRows(planner:Planner,kind:PickKind,filter:PickSource,{byChampion}:Evidence,
  ownedOnly:boolean,matchesCopy?:CopyFilter) {
  const {champions,draft,limit,advice,team} = planner;
  const pool = champions.filter(c => {
    if (ownedOnly && !c.owned.length) return false;
    switch (filter) {
      case "team": return team.has(c.id);
      case "suggested": return byChampion.get(c.id)?.recommended;
      case "featured": return byChampion.get(c.id)?.featured;
      case "popular": return !!byChampion.get(c.id)?.players;
      default: return true;
    }
  });
  const {candidates,occupied} = pickCandidates(pool,draft,kind,limit,advice,{filter,ownedOnly,route:planner,matchesCopy});
  // On Epoch a champion can be owned at a different rarity than the assigned teammate.
  const visible = matchesCopy || ownedOnly ? candidates.filter(candidate => candidate.copies.length) : candidates;
  const rows = addEvidence(visible,byChampion);
  if (filter === "popular") return rows.sort((a,b) => (b.players ?? 0)-(a.players ?? 0) || priority(a)-priority(b));
  return rows.sort((a,b) => priority(a)-priority(b)
    || Number(occupied.has(b.champion.id))-Number(occupied.has(a.champion.id))
    || byEvidence(a,b) || byRoster(a,b));
}
