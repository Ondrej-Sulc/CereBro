import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { adminHref, adminSection, tools, type ToolId } from "../navigation"

export function AdminHeader({ id, title, description, children }: {
  id: ToolId
  title?: string
  description?: React.ReactNode
  children?: React.ReactNode
}) {
  const tool = tools[id]
  const group = adminSection(id)
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <tool.icon className={`mr-1 size-4 ${group.color}`} aria-hidden />
          <Link className="hover:text-white" href="/admin">Admin</Link>
          <ChevronRight className="size-3" />
          {title ? <Link className="hover:text-white" href={adminHref(id)}>{tool.title}</Link> : group.label}
        </div>
        <h1 className="break-words text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem]">{title ?? tool.title}</h1>
        <div className="mt-1 break-words text-sm text-muted-foreground">{description ?? tool.description}</div>
      </div>
      {children && <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}
