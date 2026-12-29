import { Network } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { MasteryUsage } from "./mastery-usage"

export function MasteryUsageCard({ usage, days }: { usage: MasteryUsage; days: number }) {
  const { accounts, updatedAccounts, profiles, setups, defenseProfiles } = usage
  return (
    <Card id="masteries" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Network className="size-5 text-sky-400" aria-hidden /> Masteries
        </CardTitle>
        <CardDescription>
          Each Discord account counts once across all profiles. Totals include only setups still saved.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {([
            ["Accounts with setups", accounts, `${profiles.toLocaleString()} game profiles`],
            ["Accounts that saved", updatedAccounts, days === 1 ? "Today" : `Last ${days} days`],
            ["Saved setups", setups, "Across all profiles"],
            ["AW defense", defenseProfiles, "Profiles with defense set"],
          ] as const).map(([label, value, detail]) => (
            <div key={label}>
              <dt className="text-sm font-medium">{label}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums">{value.toLocaleString()}</dd>
              <dd className="text-xs text-muted-foreground">{detail}</dd>
            </div>
          ))}
        </dl>
        {profiles > 0 && (
          <div className="border-t pt-4">
            <h3 className="text-sm font-medium">Saved setups per profile</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {[usage.one, usage.two, usage.three].map((count, i) => (
                <div key={i}>
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">{i + 1} {i ? "setups" : "setup"}</span>
                    <span className="tabular-nums">{count.toLocaleString()} {count === 1 ? "profile" : "profiles"}</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-sky-400" style={{ width: `${100 * count / profiles}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
