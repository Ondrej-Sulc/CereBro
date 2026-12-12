"use client"

import { Input } from "@/components/ui/input"
import { Search, X } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"
import { Button } from "@/components/ui/button"

interface TableFiltersProps {
  placeholder: string
  filters: {
    name: string
    label: string
    pluralLabel?: string
    options: { label: string; value: string }[]
  }[]
}

export function TableFilters({ placeholder, filters }: TableFiltersProps) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [pending, startTransition] = useTransition()

  function apply(data?: FormData) {
    const next = new URLSearchParams(params.toString())
    next.delete("page")
    for (const key of ["query", ...filters.map(filter => filter.name)]) {
      const value = data?.get(key)?.toString().trim()
      if (value) next.set(key, value)
      else next.delete(key)
    }
    startTransition(() => router.push(next.size ? `${pathname}?${next}` : pathname, { scroll: false }))
  }

  return (
    <form key={params.toString()} role="search" className="flex flex-wrap items-center gap-2"
      onSubmit={event => { event.preventDefault(); apply(new FormData(event.currentTarget)) }}>
      <div className="relative min-w-0 grow basis-64">
        <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
        <Input type="search" name="query" aria-label={placeholder} placeholder={placeholder}
          className="bg-card pl-9" defaultValue={params.get("query") ?? ""} />
      </div>
      {filters.map(filter => (
        <select key={filter.name} name={filter.name} aria-label={filter.label}
          className="h-10 min-w-0 flex-1 basis-36 rounded-md border border-input bg-card px-2 text-sm sm:max-w-52"
          defaultValue={params.get(filter.name) ?? ""}>
          <option value="">All {filter.pluralLabel ?? filter.label}</option>
          {filter.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ))}
      <Button type="submit" disabled={pending}>{pending ? "Filtering…" : "Apply"}</Button>
      <Button type="button" variant="ghost" disabled={pending}
        onClick={event => { event.currentTarget.form?.reset(); apply() }}>
        <X className="size-4" />Reset
      </Button>
    </form>
  )
}
