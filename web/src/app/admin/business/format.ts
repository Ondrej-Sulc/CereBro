export function euro(minor: number, precision = 2) {
  return new Intl.NumberFormat("en-IE", {
    style: "currency", currency: "EUR", maximumFractionDigits: precision,
  }).format(minor / 100)
}

export function percent(numerator: number, denominator: number) {
  return denominator ? (100 * numerator / denominator).toFixed(1) + "%" : "—"
}
