import { emptyAlliances } from "../work-queues"
import { AdminHeader } from "../components/admin-header"
import { DirectoryPagination } from "../components/directory-pagination"
import type { Metadata } from "next"
import { prisma } from "@/lib/prisma"
import { Card } from "@/components/ui/card"
import { Shield, Check, X, Settings } from "lucide-react"
import Link from "next/link"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { TableFilters } from "../components/table-filters"

export const metadata: Metadata = {
  title: "Alliance Directory - CereBro",
  description:
    "View, filter, and manage alliance records, AQ reminders, features, and details.",
}
import { Prisma } from "@prisma/client"
import { Suspense } from "react"
import { CleanupAlliancesButton } from "./cleanup-button"
import { JoinAllianceButton } from "./join-button"
import { SortHeader } from "../components/sort-header"
import { ensureAdmin } from "../actions"

interface AdminAlliancesPageProps {
  searchParams: Promise<{
    query?: string
    page?: string
    pageSize?: string
    members?: string
    reminders?: string
    sortBy?: string
    order?: "asc" | "desc"
  }>
}

export default async function AdminAlliancesPage({ searchParams }: AdminAlliancesPageProps) {
  await ensureAdmin("MANAGE_ALLIANCES")
  const params = await searchParams
  const query = params.query || ""
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1)
  const pageSize = Math.min(100, Math.max(1, parseInt(params.pageSize || "20", 10) || 20))
  const remindersFilter = params.reminders
  
  // Whitelist sort fields and order
  const allowedSortFields = ["name", "members", "createdAt"]
  const sortBy = allowedSortFields.includes(params.sortBy || "") ? params.sortBy! : "name"
  const order = params.order === "desc" ? "desc" : "asc"

  const where: Prisma.AllianceWhereInput = {
    AND: [
      params.members === "empty" ? emptyAlliances : params.members === "occupied" ? { members: { some: {} } } : {},
      query ? {
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { tag: { contains: query, mode: "insensitive" } },
          { id: query }, { guildId: query },
        ]
      } : {},
      remindersFilter === "active" ? { 
        aqReminderSettings: { 
          OR: [
            { section1ReminderEnabled: true },
            { section2ReminderEnabled: true },
            { finalReminderEnabled: true }
          ] 
        } 
      } : remindersFilter === "disabled" ? { 
        OR: [
          { aqReminderSettings: null },
          { 
            aqReminderSettings: { 
              section1ReminderEnabled: false, 
              section2ReminderEnabled: false, 
              finalReminderEnabled: false 
            } 
          }
        ] 
      } : {}
    ]
  }

  // Handle member count sorting specifically
  const orderBy: Prisma.AllianceOrderByWithRelationInput = sortBy === "members" 
    ? { members: { _count: order } }
    : { [sortBy]: order }

  const [alliances, totalCount] = await Promise.all([
    prisma.alliance.findMany({
      where,
      orderBy: [orderBy, { id: "asc" }],
      include: {
        _count: {
          select: { members: true }
        },
        aqReminderSettings: true
      },
      skip: (page - 1) * pageSize,
      take: pageSize
    }),
    prisma.alliance.count({ where })
  ])


  const filters = [
    {
      name: "members", label: "Membership", pluralLabel: "member counts",
      options: [{ label: "Empty", value: "empty" }, { label: "Has members", value: "occupied" }]
    },
    {
      name: "reminders",
      label: "AQ Reminders",
      pluralLabel: "AQ Reminders",
      options: [
        { label: "Active", value: "active" },
        { label: "Disabled", value: "disabled" }
      ]
    }
  ]

  return (
    <div className="space-y-6">
      <AdminHeader id="alliances">
        <Badge variant="outline" className="px-3 py-1 text-sm">{totalCount.toLocaleString()} matching</Badge>
        <CleanupAlliancesButton />
      </AdminHeader>

      <Suspense fallback={<div className="h-10 w-full bg-muted animate-pulse rounded-md" />}>
        <TableFilters placeholder="Name, tag, alliance or Discord server ID" filters={filters} />
      </Suspense>

      <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHeader field="name" label="Name" sortBy={sortBy} order={order} params={params as Record<string, string | string[] | undefined>} />
                <SortHeader field="members" label="Members" className="text-right" sortBy={sortBy} order={order} params={params as Record<string, string | string[] | undefined>} />
                <TableHead>AQ Reminders</TableHead>
                <TableHead>Features</TableHead>
                <SortHeader field="createdAt" label="Created" sortBy={sortBy} order={order} params={params as Record<string, string | string[] | undefined>} />
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alliances.map((alliance) => (
                <TableRow key={alliance.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center space-x-2">
                      <Shield className="h-4 w-4 text-muted-foreground" />
                      <Link className="hover:text-primary hover:underline" href={`/admin/alliances/${alliance.id}`}>
                        {alliance.tag && <span className="mr-1 text-muted-foreground">[{alliance.tag}]</span>}{alliance.name}
                      </Link>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">{alliance._count.members}</TableCell>
                  <TableCell>
                    {alliance.aqReminderSettings?.section1ReminderEnabled || 
                     alliance.aqReminderSettings?.section2ReminderEnabled || 
                     alliance.aqReminderSettings?.finalReminderEnabled ? (
                      <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-300">
                        <Check className="mr-1 h-3 w-3" /> Active
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <X className="mr-1 h-3 w-3" /> Disabled
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="text-sm text-muted-foreground">
                      {alliance.enabledFeatureCommands.length} enabled
                    </span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {new Date(alliance.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <JoinAllianceButton allianceId={alliance.id} allianceName={alliance.name} />
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/admin/alliances/${alliance.id}`}>
                          <Settings className="mr-2 h-4 w-4" />
                          Details
                        </Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {alliances.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground h-24">
                    No alliances found matching your search criteria.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          <DirectoryPagination page={page} pageSize={pageSize} total={totalCount} params={params} />
      </Card>
    </div>
  )
}
