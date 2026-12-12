import Link from "next/link"
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { buildSearchParams } from "@/lib/utils"
import { computePaginationWindow } from "@/lib/pagination"

export function DirectoryPagination({ page, pageSize, total, params, anchor = "" }: {
  page: number
  pageSize: number
  anchor?: string
  total: number
  params: Record<string, string | string[] | undefined>
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages === 1 && page === 1) return null
  const { windowStart, windowEnd } = computePaginationWindow(Math.min(page, pages), pages)
  const href = (value: number) => buildSearchParams(params, { page: String(value) }) + anchor
  function jump(value: number, label: string, Icon: typeof ChevronLeft) {
    if (value < 1 || value > pages || value === page) {
      return <Button size="icon" variant="ghost" aria-label={label} disabled><Icon /></Button>
    }
    return <Button size="icon" variant="ghost" asChild><Link aria-label={label} href={href(value)}><Icon /></Link></Button>
  }
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
      <span>{page > pages ? "Page unavailable" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total.toLocaleString()}`}</span>
      <div className="flex items-center">
        {jump(1, "First page", ChevronsLeft)}
        {jump(Math.min(page - 1, pages), "Previous page", ChevronLeft)}
        <span className="px-2 sm:hidden">{page} / {pages}</span>
        {Array.from({ length: windowEnd - windowStart + 1 }, (_, index) => windowStart + index).map(value => (
          <Button key={value} className="hidden size-9 sm:inline-flex" variant={value === page ? "secondary" : "ghost"} asChild>
            <Link aria-current={value === page ? "page" : undefined} href={href(value)}>{value}</Link>
          </Button>
        ))}
        {jump(page + 1, "Next page", ChevronRight)}
        {jump(pages, "Last page", ChevronsRight)}
      </div>
    </nav>
  )
}
