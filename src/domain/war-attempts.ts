/** Extra rows describe recorded attempts. The original assignment remains the map/briefing row. */
export type AttemptInfo = {
  attemptNumber?: number;
  attemptCount?: number;
  contribution?: number | null;
};

export function fightCredit(fight: AttemptInfo) {
  return fight.contribution == null ? 1 / (fight.attemptCount || 1) : fight.contribution / 100;
}

export function creditLabel(fight: AttemptInfo) {
  const percentage = Number((fightCredit(fight) * 100).toFixed(1));
  return (fight.contribution == null && (fight.attemptCount ?? 1) > 1 ? "≈" : "") + percentage + "%";
}

export function attemptLabel(fight: AttemptInfo) {
  if ((fight.attemptCount ?? 1) === 1) return "";
  return fight.attemptNumber === fight.attemptCount ? "Cleanup" : "Attempt " + (fight.attemptNumber ?? 1);
}

export function isSolo(fight: AttemptInfo & { death: number }) {
  return (fight.attemptCount ?? 1) === 1 && fight.death === 0;
}

export type AttemptInput = {
  id?: string;
  playerId: string;
  attackerId: number;
  death: number;
  contribution: number | null;
};

export function validContributions(rows: Pick<AttemptInput, "contribution">[]) {
  if (rows.every(row => row.contribution === null)) return true;
  return rows.length > 1 && rows.every(({ contribution: n }) => n != null && Number.isInteger(n) && n >= 0 && n <= 100)
    && rows.reduce((sum, row) => sum + (row.contribution ?? 0), 0) === 100;
}

// Editing any percentage balances the last other row. Keep earlier explicit splits intact where possible.
export function setContribution(rows: AttemptInput[], index: number, value: number): AttemptInput[] {
  const result = rows.map(row => ({ ...row, contribution: row.contribution ?? Math.floor(100 / rows.length) }));
  result[index].contribution = value;
  let left = 100 - value;
  const others = result.filter((_, i) => i !== index);
  others.forEach((row, i) => {
    row.contribution = i === others.length - 1 ? left : Math.min(row.contribution, left);
    left -= row.contribution;
  });
  return result;
}
