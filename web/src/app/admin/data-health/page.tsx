import { redirect } from "next/navigation"
import { ensureAdmin } from "../actions"
import { canAccess } from "../navigation"
import { scanHealth } from "./scan"
import type { ReportParams } from "../components/report-params"
import { HealthReport } from "./report"

export const metadata = { title: "Data Health - CereBro" }

export default async function DataHealth({ searchParams }: { searchParams: Promise<ReportParams> }) {
  const user = await ensureAdmin()
  if (!canAccess("data-health", user)) redirect("/admin")
  const [results, params] = await Promise.all([scanHealth(user), searchParams])
  return <HealthReport results={results} params={params} />
}
