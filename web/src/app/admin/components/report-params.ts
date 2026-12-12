export type ReportParams = Record<string, string | string[] | undefined>

export function param(value: ReportParams[string]) {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

export function reportPage(value: ReportParams[string], total: number, size: number) {
  const page = Number(param(value))
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, Math.max(1, Math.ceil(total / size))) : 1
}
