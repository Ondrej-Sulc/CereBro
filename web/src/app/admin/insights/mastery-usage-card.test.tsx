import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { MasteryUsageCard } from "./mastery-usage-card"

it("distinguishes accounts, recent savers and profile counts", () => {
  const usage = { accounts: 4, profiles: 6, updatedAccounts: 3, setups: 10, defenseProfiles: 2, one: 3, two: 2, three: 1 }
  const html = renderToStaticMarkup(<MasteryUsageCard usage={usage} days={7} />)
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
  expect(text).toContain("Accounts with setups 4 6 game profiles")
  expect(text).toContain("Accounts that saved 3 Last 7 days")
  expect(text).toContain("Saved setups 10")
  expect(text).toContain("AW defense 2")
  expect(text).toContain("3 setups 1 profile")
})

it("shows zero counts without percentages when nobody has saved a setup", () => {
  const usage = { accounts: 0, profiles: 0, updatedAccounts: 0, setups: 0, defenseProfiles: 0, one: 0, two: 0, three: 0 }
  const html = renderToStaticMarkup(<MasteryUsageCard usage={usage} days={1} />)
  expect(html).toContain("Today")
  expect(html).not.toContain("Saved setups per profile")
  expect(html).not.toContain("NaN")
})
