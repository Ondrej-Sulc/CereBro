import { getChampionImageUrl } from "@/lib/championHelper"
import { tierLabel } from "@/components/admin/war-range"

export type Finding = {
  title: string
  detail: string
  href: string
  severity: "error" | "review"
}

export function portraitValid(images: unknown) {
  const url = getChampionImageUrl(images, "128")
  if (/^\/(?!\/)[^\s\\]+$/.test(url)) return true
  return /^https?:\/\//i.test(url) && URL.canParse(url)
}

export function duplicateNames(records: { name: string }[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()
  for (const { name } of records) {
    const key = normalize(name)
    if (seen.has(key)) duplicates.add(key)
    seen.add(key)
  }
  return (name: string) => duplicates.has(normalize(name))
}

type Rule = {
  group: string
  label: string
  href: string
  minTier: number | null
  maxTier: number | null
}

// Group by independent rule scope first. An inclusive range only needs to
// be compared with the furthest-reaching previous range in that scope.
export function rangeFindings(rules: Rule[]): Finding[] {
  const results: Finding[] = []
  const active = new Map<string, Rule>()
  const low = (rule: Rule) => rule.minTier ?? 1
  const high = (rule: Rule) => rule.maxTier ?? Infinity
  const describe = (rule: Rule) => rule.label + " · " + tierLabel(rule.minTier, rule.maxTier)
  for (const rule of [...rules].sort((a, b) => low(a) - low(b))) {
    const { group, href } = rule
    if (low(rule) < 1 || high(rule) < low(rule)) {
      results.push({ title: describe(rule), detail: "Invalid tier range", href, severity: "error" })
      continue
    }
    const previous = active.get(group)
    if (previous && low(rule) <= high(previous)) {
      results.push({ title: describe(rule), detail: "Overlaps " + describe(previous), href, severity: "review" })
    }
    if (!previous || high(previous) < high(rule)) active.set(group, rule)
  }
  return results
}
