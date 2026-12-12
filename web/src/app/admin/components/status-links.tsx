import Link from "next/link"
import { cn } from "@/lib/utils"

export function StatusLinks({ options, active }: {
  options: { value: string; label: string; href: string; count: number }[]
  active: string
}) {
  return (
    <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
      {options.map(({ value, label, href, count }) => (
        <Link key={value} href={href} aria-current={value === active ? "page" : undefined} scroll={false}
          className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium",
            value === active ? "border-cyan-300/40 bg-cyan-400/10 text-cyan-200" : "bg-card text-slate-300 hover:border-slate-500")}>
          {label}<span className="rounded bg-white/5 px-1.5 text-xs leading-5">{count.toLocaleString()}</span>
        </Link>
      ))}
    </nav>
  )
}
