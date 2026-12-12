"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ChevronRight, PanelLeftClose, PanelLeftOpen, Search, ShieldCheck } from "lucide-react"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { adminGroups, adminHref, tools, type AdminAccess } from "./navigation"

const collapsedKey = "admin-sidebar-collapsed"
function subscribe(update: () => void) {
  window.addEventListener("storage", update)
  window.addEventListener(collapsedKey, update)
  return () => {
    window.removeEventListener("storage", update)
    window.removeEventListener(collapsedKey, update)
  }
}
function readCollapsed() {
  return localStorage.getItem(collapsedKey) === "true"
}

export function AdminSidebar(access: AdminAccess) {
  const pathname = usePathname()
  const router = useRouter()
  const groups = adminGroups(access)
  const [open, setOpen] = useState(false)
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false)
  const current = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    const link = current.current
    const nav = link?.closest("nav")
    if (!link || !nav) return
    if (link.offsetTop < nav.scrollTop || link.offsetTop + link.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = link.offsetTop - (nav.clientHeight - link.offsetHeight) / 2
    }
  }, [pathname, collapsed])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.defaultPrevented) {
        event.preventDefault()
        setOpen(value => !value)
      }
    }
    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [])

  return (
    <>
      <aside className={cn("sticky top-[var(--site-header-height)] hidden h-[calc(100dvh-var(--site-header-height))] shrink-0 flex-col border-r bg-[#0a1121] p-3 lg:flex", collapsed ? "w-[68px]" : "w-[220px]")}>
        <div className="mb-3 flex items-center justify-between gap-2">
          {!collapsed && <span className="flex items-center gap-2 pl-2 text-sm font-semibold text-slate-100"><ShieldCheck className="size-5 text-cyan-300" />Admin</span>}
          <button type="button" className="mx-auto rounded-md p-2 text-slate-400 hover:bg-muted hover:text-white last:mr-0 first:last:mr-auto"
            aria-label={collapsed ? "Expand admin navigation" : "Collapse admin navigation"}
            onClick={() => {
              localStorage.setItem(collapsedKey, String(!collapsed))
              window.dispatchEvent(new Event(collapsedKey))
            }}>
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
        <button type="button" title="Find admin tools" aria-label="Find admin tools" onClick={() => setOpen(true)}
          className="mb-4 flex h-9 shrink-0 items-center justify-center gap-2 rounded-md border bg-slate-950/60 px-2.5 text-[13px] text-slate-400 hover:border-slate-500 hover:text-white">
          <Search className="size-4" />
          {!collapsed && <>Find a tool<kbd className="ml-auto rounded border px-1 text-[10px]">Ctrl K</kbd></>}
        </button>
        <nav aria-label="Admin" className="relative min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
          {groups.map(group => (
            <div key={group.label} className={cn("space-y-0.5", collapsed && "border-t pt-2 first:border-none first:pt-0")}>
              <h2 className={collapsed ? "sr-only" : "px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400"}>{group.label}</h2>
              {group.ids.map(id => {
                const href = adminHref(id)
                const tool = tools[id]
                const active = pathname === href || (id !== "dashboard" && pathname.startsWith(href + "/"))
                return (
                  <Link key={id} href={href} prefetch={false} aria-current={active ? "page" : undefined}
                    ref={active ? current : undefined} title={collapsed ? tool.title : undefined}
                    className={cn("flex h-9 items-center gap-3 rounded-md px-2.5 text-[13px] font-medium transition-colors",
                      collapsed && "justify-center",
                      active ? "bg-cyan-400/10 text-cyan-200 ring-1 ring-inset ring-cyan-300/15" : "text-slate-300 hover:bg-slate-800/70 hover:text-white")}>
                    <tool.icon className={cn("size-4 shrink-0", !active && "text-slate-400")} />
                    <span className={collapsed ? "sr-only" : undefined}>{tool.title}</span>
                    {active && !collapsed && <ChevronRight className="ml-auto size-3.5" />}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
      </aside>

      <button type="button" onClick={() => setOpen(true)}
        className="sticky top-[var(--site-header-height)] z-30 flex h-12 items-center gap-2 border-b bg-slate-900 px-4 text-sm lg:hidden">
        <ShieldCheck className="size-4 text-cyan-300" /> Admin
        <span className="ml-auto text-xs text-slate-300">Find a tool</span><Search className="size-4" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined} className="z-[120] w-[calc(100%-1.5rem)] overflow-hidden rounded-xl border-slate-700 bg-slate-900 p-0">
          <DialogTitle className="sr-only">Find an admin tool</DialogTitle>
          <Command className="bg-transparent">
            <CommandInput placeholder="Search admin tools…" className="h-14 pr-8" />
            <CommandList className="max-h-[min(60dvh,480px)] p-1">
              <CommandEmpty>No matching tools</CommandEmpty>
              {groups.map(group => (
                <CommandGroup key={group.label} heading={group.label}>
                  {group.ids.map(id => {
                    const tool = tools[id]
                    return (
                      <CommandItem key={id} value={tool.title} keywords={[group.label, tool.description, id]}
                        className="cursor-pointer gap-3 rounded-md p-3 data-[selected=true]:bg-cyan-400/10"
                        onSelect={() => { setOpen(false); router.push(adminHref(id)) }}>
                        <tool.icon className={group.color} />
                        <div>{tool.title}<div className="text-xs text-slate-400">{tool.description}</div></div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  )
}
