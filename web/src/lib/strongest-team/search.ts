import { bonus, rules, type Candidate } from "./model";

export const limit = 40;
export type PickMode = "lock" | "exclude";
export type Picks = Record<string, PickMode>;
export type Activation = { name: string; owner: Candidate; partner: Candidate; gain: number };
export type Lineup = {
  members: Candidate[];
  gains: number[];
  solo: number;
  total: number;
  active: Activation[];
};
export type Result = { teams: Lineup[]; count: number; poolSize: number; baseline: Lineup | null };

export function shortlist(sorted: Candidate[], picks: Picks) {
  const locks = sorted.filter((c) => picks[c.entry.id] === "lock");
  const pool = locks.concat(sorted.filter((c) => !picks[c.entry.id])).slice(0, limit);
  return { pool, locked: locks.length };
}

// Precompute every qualifying owner/partner edge once. Multiple partners may
// trigger the same row, and unique rows also share an activation across owners.
function edges(pool: Candidate[]) {
  type Edge = { key: number; name: string; owner: number; partner: number; gains: number[] };
  const index = new Map(pool.map((c, i) => [c.tier, i]));
  const pairs = Array.from({ length: pool.length }, () =>
    Array.from({ length: pool.length }, (): Edge[] => []),
  );
  const keys = new Map<string, number>();
  for (const rule of rules) {
    const owners = rule.owners.flatMap((id) => (index.has(id) ? [index.get(id)!] : []));
    if (!owners.length) continue;
    const partners = rule.partners.flatMap((id) => (index.has(id) ? [index.get(id)!] : []));
    if (!partners.length) continue;
    const gains = pool.map((c) => bonus(c, rule));
    if (!gains.some(Boolean)) continue;
    for (const owner of owners) {
      const id = rule.unique ? rule.id : rule.id + ":" + owner;
      if (!keys.has(id)) keys.set(id, keys.size);
      for (const partner of partners)
        if (owner !== partner) {
          pairs[Math.min(owner, partner)][Math.max(owner, partner)].push({
            key: keys.get(id)!,
            name: rule.name,
            owner,
            partner,
            gains,
          });
        }
    }
  }
  return { pairs, seen: new Uint32Array(keys.size) };
}

// Yield between batches so an in-progress calculation can be cancelled on edits.
export function* search(pool: Candidate[], locked: number, size: number): Generator<number, Result> {
  const n = pool.length;
  if (n < size || locked > size || size < 2 || size > 5)
    return { teams: [], count: 0, poolSize: n, baseline: null };
  const { pairs, seen } = edges(pool);
  const indices = Array.from({ length: size }, (_, i) => i);
  const teams: Lineup[] = [];
  let count = 0,
    baseline: Lineup | null = null;
  const gains = new Array<number>(size);
  const active: Activation[] = [];
  for (;;) {
    count++;
    gains.fill(0);
    active.length = 0;
    let solo = 0,
      totalGain = 0;
    for (let i = 0; i < size; i++) {
      solo += pool[indices[i]].solo;
      for (let j = i + 1; j < size; j++) {
        const pair = pairs[indices[i]][indices[j]];
        for (let k = 0; k < pair.length; k++) {
          const edge = pair[k];
          if (seen[edge.key] === count) continue;
          seen[edge.key] = count;
          let gain = 0;
          for (let pos = 0; pos < size; pos++) {
            const value = edge.gains[indices[pos]];
            gains[pos] += value;
            gain += value;
          }
          totalGain += gain;
          if (gain)
            active.push({ name: edge.name, owner: pool[edge.owner], partner: pool[edge.partner], gain });
        }
      }
    }
    const total = solo + totalGain;
    if (teams.length < 5 || total > teams[4].total) {
      const lineup = {
        members: indices.map((i) => pool[i]),
        solo,
        total,
        gains: gains.slice(),
        active: active.slice(),
      };
      baseline ??= lineup;
      teams.push(lineup);
      teams.sort((a, b) => b.total - a.total);
      if (teams.length > 5) teams.pop();
    }
    let pos = size - 1;
    while (pos >= locked && indices[pos] === n - size + pos) pos--;
    if (pos < locked) break;
    indices[pos]++;
    while (++pos < size) indices[pos] = indices[pos - 1] + 1;
    if (count % 2048 === 0) yield count;
  }
  return { teams, count, poolSize: n, baseline };
}
