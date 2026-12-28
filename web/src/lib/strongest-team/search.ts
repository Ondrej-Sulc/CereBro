import { bonus, rules, type Candidate } from "./model";
import { roundPrestigeToGameDisplay } from "../mcoc-prestige";

export type PickMode = "lock" | "exclude";
export type Picks = Record<string, PickMode>;
export type Activation = { name: string; owner: Candidate; partner: Candidate; gain: number; partial: boolean };
export type Lineup = {
  members: Candidate[];
  gains: number[];
  unknownGains: boolean[];
  solo: number;
  total: number;
  rounding: number;
  active: Activation[];
};
export type Result = { teams: Lineup[]; count: number; poolSize: number; baseline: Lineup | null };

// At max level, 6★ R5 has similar base stats to 7★ R1, or R2 after ascension.
function rankBand({ entry }: Candidate) {
  return entry.rank + (entry.stars === 7 ? 4 : entry.ascensionLevel > 0 ? 1 : 0);
}

export function shortlist(sorted: Candidate[], picks: Picks, size = 5) {
  const locks = sorted.filter((c) => picks[c.entry.id] === "lock");
  const available = sorted.filter((c) => !picks[c.entry.id]);
  const ranks = available.map(rankBand).sort((a, b) => b - a);
  const highest = Math.max(ranks[0] ?? 0, ...locks.map(rankBand));
  // Keep the entire boundary rank, widening only if we can't fill the open slots.
  const cutoff = Math.min(highest - 1, ranks[size - locks.length - 1] ?? 0);
  const pool = locks.length >= size ? locks : locks.concat(available.filter((c) => rankBand(c) >= cutoff));
  return { pool, locked: locks.length };
}

// Precompute every qualifying owner/partner edge once. Multiple partners may
// trigger the same row, and unique rows also share an activation across owners.
function* edges(pool: Candidate[], size: number) {
  type Edge = { key: number; name: string; owner: number; partner: number; gains: number[]; unknown: boolean[] };
  const index = new Map(pool.map((c, i) => [c.tier, i]));
  const pairs = pool.map(() => new Array<Edge[] | undefined>(pool.length));
  const keys = new Map<string, number>();
  const untargeted = new Map<string, (number | null)[]>();
  const bounds = pool.map(() => new Float64Array(pool.length));
  let work = 0;
  for (const rule of rules) {
    const owners = rule.owners.flatMap((id) => (index.has(id) ? [index.get(id)!] : []));
    if (!owners.length) continue;
    const partners = rule.partners.flatMap((id) => (index.has(id) ? [index.get(id)!] : []));
    if (!partners.length) continue;
    work += pool.length;
    if (work >= 2048) {
      yield 0;
      work = 0;
    }
    // Many team-wide rules have identical parts. Only the recipient amounts
    // are shared within this pool. Activation keys and partners stay separate.
    const key = rule.targets.length ? undefined : JSON.stringify(rule.parts);
    let amounts = key === undefined ? undefined : untargeted.get(key);
    if (!amounts) {
      amounts = pool.map((c) => bonus(c, rule));
      if (key !== undefined) untargeted.set(key, amounts);
    }
    if (amounts.every((v) => v === 0)) continue;
    // Rank by the known portion only. A missing recipient can still enable the entire rule.
    const gains = amounts.map((v) => v ?? 0);
    const unknown = amounts.map((v) => v == null);
    const best = gains
      .map((_, i) => i)
      .filter((i) => gains[i] > 0)
      .sort((a, b) => gains[b] - gains[a])
      .slice(0, size);
    for (const owner of owners) {
      const id = rule.unique ? rule.id : rule.id + ":" + owner;
      if (!keys.has(id)) keys.set(id, keys.size);
      for (const partner of partners)
        if (owner !== partner) {
          // Overcount shared activations and ignore penalties for a safe upper bound.
          let upper = Math.max(0, gains[owner]) + Math.max(0, gains[partner]);
          let slots = size - 2;
          for (const i of best) {
            if (!slots) break;
            if (i === owner || i === partner) continue;
            upper += gains[i];
            slots--;
          }
          bounds[owner][partner] += upper;
          bounds[partner][owner] += upper;
          const pair = (pairs[Math.min(owner, partner)][Math.max(owner, partner)] ??= []);
          pair.push({
            key: keys.get(id)!,
            name: rule.name,
            owner,
            partner,
            gains,
            unknown,
          });
        }
    }
  }
  return { pairs, bounds, seen: new Float64Array(keys.size) };
}

// Yield between batches so an in-progress calculation can be cancelled on edits.
export function* search(pool: Candidate[], locked: number, size: number): Generator<number, Result> {
  const n = pool.length;
  if (n < size || locked > size || size < 2 || size > 5)
    return { teams: [], count: 0, poolSize: n, baseline: null };
  const { pairs, bounds, seen } = yield* edges(pool, size);
  const indices = Array.from({ length: size }, (_, i) => i);
  const teams: Lineup[] = [];
  let count = 1;
  for (let k = 1; k <= size - locked; k++) count = (count * (n - locked - k + 1)) / k;
  let scored = 0;
  const gains = new Array<number>(size);
  const unknownGains = new Array<boolean>(size);
  const active: Activation[] = [];
  function score() {
    scored++;
    gains.fill(0);
    unknownGains.fill(false);
    active.length = 0;
    let solo = 0,
      totalGain = 0;
    for (let i = 0; i < size; i++) {
      solo += pool[indices[i]].solo;
      for (let j = i + 1; j < size; j++) {
        const pair = pairs[indices[i]][indices[j]];
        if (!pair) continue;
        for (let k = 0; k < pair.length; k++) {
          const edge = pair[k];
          if (seen[edge.key] === scored) continue;
          seen[edge.key] = scored;
          let gain = 0;
          let partial = false;
          for (let pos = 0; pos < size; pos++) {
            if (edge.unknown[indices[pos]]) {
              partial = true;
              unknownGains[pos] = true;
            }
            const value = edge.gains[indices[pos]];
            gains[pos] += value;
            gain += value;
          }
          totalGain += gain;
          if (gain || partial)
            active.push({ name: edge.name, owner: pool[edge.owner], partner: pool[edge.partner], gain, partial });
        }
      }
    }
    let total = solo;
    for (let i = 0; i < size; i++) {
      const member = pool[indices[i]];
      gains[i] = roundPrestigeToGameDisplay(member.rawSolo + gains[i]) - member.solo;
      total += gains[i];
    }
    if (teams.length < 5 || total > teams[4].total) {
      const lineup = {
        members: indices.map((i) => pool[i]),
        solo,
        total,
        rounding: total - solo - totalGain,
        gains: gains.slice(),
        unknownGains: unknownGains.slice(),
        active: active.slice(),
      };
      teams.push(lineup);
      teams.sort((a, b) => b.total - a.total);
      if (teams.length > 5) teams.pop();
    }
  }
  score();
  const baseline = teams[0];
  if (count === 1) return { teams, count, poolSize: n, baseline };

  // Charge each future pair to its earlier member. With k slots left, i can
  // earn at most its solo PI plus its k-1 best bonuses with later members.
  const potential = Array.from({ length: size + 1 }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    const row = bounds[i].slice(i + 1).sort().reverse();
    potential[1][i] = pool[i].solo;
    for (let k = 2; k <= size && k <= n - i; k++) potential[k][i] = potential[k - 1][i] + row[k - 2];
  }
  // Track bonuses to already chosen members separately, at full weight.
  const links = potential.map(() => new Float64Array(n));
  const suffix = potential.map(() => new Float64Array(n));
  let work = 0;
  function* visit(start: number, k: number, fixed: number): Generator<number> {
    work += (n - start) * Math.max(1, k - 1);
    if (work >= 32768) {
      work = 0;
      yield scored;
    }
    const linked = links[k];
    if (k === 1) {
      // The first combination was already scored as the solo baseline.
      for (let i = Math.max(start, size); i < n; i++) {
        if (teams.length === 5 && fixed + pool[i].solo + linked[i] <= teams[4].total) continue;
        indices[size - 1] = i;
        score();
      }
      return;
    }
    const upper = suffix[k];
    // After pass r, upper[i] bounds r distinct picks strictly after i.
    // Read the previous pass before including i in the running maximum.
    upper.fill(0, start);
    for (let r = 1; r < k; r++) {
      const values = potential[r];
      let bestLater = 0;
      for (let i = n - r; i >= start; i--) {
        const take = values[i] + linked[i] + upper[i];
        upper[i] = bestLater;
        bestLater = Math.max(bestLater, take);
      }
    }
    for (let i = start; i <= n - k; i++) {
      if (teams.length === 5 && fixed + potential[k][i] + linked[i] + upper[i] <= teams[4].total) continue;
      indices[size - k] = i;
      const next = links[k - 1];
      for (let j = i + 1; j < n; j++) next[j] = linked[j] + bounds[i][j];
      yield* visit(i + 1, k - 1, fixed + pool[i].solo + linked[i]);
    }
  }
  const initial = links[size - locked];
  // Bounds use rounded solo scores and unrounded bonuses. Allow for up to
  // five PI in each direction per member before pruning any branch.
  let fixed = size * 10;
  for (let i = 0; i < locked; i++) {
    fixed += pool[i].solo + initial[i];
    for (let j = i + 1; j < n; j++) initial[j] += bounds[i][j];
  }
  yield* visit(locked, size - locked, fixed);
  return { teams, count, poolSize: n, baseline };
}
