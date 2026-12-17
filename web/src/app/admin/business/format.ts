// Node and browsers can use different ICU spacing and month abbreviations.
// Build the report's English labels from the same UTC fields in both renders.
const months = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

export function utcMonthYear(date: Date) {
  return `${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

export function utcDayMonth(date: Date) {
  return `${date.getUTCDate()} ${months[date.getUTCMonth()].slice(0, 3)}`
}

function utcDate(date: Date) {
  return `${utcDayMonth(date)} ${date.getUTCFullYear()}`
}

export function utcDateTime(date: Date) {
  return `${utcDate(date)}, ${date.toISOString().slice(11, 16)}`
}

export function utcDateRange(start: Date, endExclusive: Date) {
  const last = new Date(endExclusive.getTime() - 1)
  if (start.getUTCFullYear() !== last.getUTCFullYear()) return `${utcDate(start)} – ${utcDate(last)}`
  if (start.getUTCMonth() !== last.getUTCMonth()) return `${utcDayMonth(start)} – ${utcDate(last)}`
  if (start.getUTCDate() === last.getUTCDate()) return utcDate(last)
  return `${start.getUTCDate()}–${utcDate(last)}`
}

export function euro(minor: number, precision = 2) {
  return new Intl.NumberFormat("en-IE", {
    style: "currency", currency: "EUR", maximumFractionDigits: precision,
  }).format(minor / 100)
}

export function percent(numerator: number, denominator: number) {
  return denominator ? (100 * numerator / denominator).toFixed(1) + "%" : "—"
}
