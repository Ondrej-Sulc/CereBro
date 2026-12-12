import { AdminHeader } from "../components/admin-header"
import { DirectoryPagination } from "../components/directory-pagination"
import type { Metadata } from "next"
import { prisma } from "@/lib/prisma"
import { Card } from "@/components/ui/card"
import { UserCircle } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { TableFilters } from "../components/table-filters"
import { Prisma } from "@prisma/client"
import { Suspense } from "react"
import { canAccess } from "../navigation"
import Link from "next/link"
import { SortHeader } from "../components/sort-header"
import { EditPermissionsDialog } from "./components/edit-permissions-dialog"
import { ensureAdmin } from "../actions"

export const metadata: Metadata = {
  title: "User Management - CereBro",
  description:
    "Browse, filter, and manage player profiles, alliance membership, roles, and admin permissions.",
}

interface AdminUsersPageProps {
  searchParams: Promise<{
    query?: string
    page?: string
    pageSize?: string
    role?: string
    status?: string
    alliance?: string
    sortBy?: string
    order?: "asc" | "desc"
  }>
}

export default async function AdminUsersPage({ searchParams }: AdminUsersPageProps) {
  const user = await ensureAdmin("MANAGE_USERS")

  const params = await searchParams
  const query = params.query || ""
  const page = Math.max(1, parseInt(params.page || "1") || 1)
  const pageSize = Math.max(1, Math.min(100, parseInt(params.pageSize || "50") || 50))  
  const roleFilter = params.role
  const statusFilter = params.status
  const allianceId = params.alliance

  // Whitelist sort fields and order
  const allowedSortFields = ["createdAt", "ingameName", "summonerPrestige", "roster"]
  const sortBy = allowedSortFields.includes(params.sortBy || "") ? params.sortBy! : "createdAt"
  const order = params.order === "asc" ? "asc" : "desc"

  const conditions: Prisma.PlayerWhereInput[] = []

  if (query) {
    conditions.push({
      OR: [
        { ingameName: { contains: query, mode: 'insensitive' } },
        { discordId: { contains: query, mode: 'insensitive' } },
        { alliance: { name: { contains: query, mode: 'insensitive' } } }
      ]
    })
  }

  if (roleFilter === "admin") {
    conditions.push({
      botUser: { isBotAdmin: true }
    })
  } else if (roleFilter === "delegated") {
    conditions.push({ botUser: { isBotAdmin: false, permissions: { isEmpty: false } } })
  } else if (roleFilter === "officer") {
    conditions.push({ isOfficer: true })
  } else if (roleFilter === "trusted") {
    conditions.push({ isTrustedUploader: true })
  }

  if (statusFilter === "active") {
    conditions.push({ isActive: true })
  } else if (statusFilter === "inactive") {
    conditions.push({ isActive: false })
  }

  if (allianceId) {
    conditions.push({ allianceId })
  }

  const where: Prisma.PlayerWhereInput = conditions.length > 0 ? { AND: conditions } : {}

  const orderBy: Prisma.PlayerOrderByWithRelationInput = sortBy === "roster" 
    ? { roster: { _count: order } }
    : sortBy === "summonerPrestige"
      ? { summonerPrestige: { sort: order, nulls: "last" } }
      : { [sortBy]: order }

  const [players, totalCount, alliances] = await Promise.all([
    prisma.player.findMany({
      where,
      orderBy: [orderBy, { id: "asc" }],
      select: {
        id: true, avatar: true, discordId: true, ingameName: true, createdAt: true,
        isOfficer: true, isTrustedUploader: true, isActive: true,
        summonerPrestige: true, championPrestige: true,
        alliance: { select: { id: true, name: true } },
        botUser: { select: { id: true, permissions: true, isBotAdmin: true } },
        _count: {
          select: { roster: true }
        }
      },
      skip: (page - 1) * pageSize,
      take: pageSize
    }),
    prisma.player.count({ where }),
    prisma.alliance.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' }
    })
  ])


  const filters = [
    {
      name: "role",
      label: "Role",
      pluralLabel: "Roles",
      options: [
        { label: "Bot Admin", value: "admin" },
        { label: "Delegated admin", value: "delegated" },
        { label: "Officer", value: "officer" },
        { label: "Trusted Uploader", value: "trusted" }
      ]
    },
    {
      name: "status",
      label: "Status",
      pluralLabel: "Statuses",
      options: [
        { label: "Active", value: "active" },
        { label: "Inactive", value: "inactive" }
      ]
    },
    {
        name: "alliance",
        label: "Alliance",
        pluralLabel: "Alliances",
        options: alliances.map(a => ({ label: a.name, value: a.id }))
    }
  ]

  return (
    <div className="space-y-6">
      <AdminHeader id="users">
        <Badge variant="outline" className="px-3 py-1 text-sm">{totalCount.toLocaleString()} matching</Badge>
      </AdminHeader>

      <Suspense fallback={<div className="h-10 w-full bg-muted animate-pulse rounded-md" />}>
        <TableFilters placeholder="Player, Discord ID or alliance" filters={filters} />
      </Suspense>

      <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHeader field="ingameName" label="User Profile" sortBy={sortBy} order={order} params={params} />
                <TableHead>Alliance</TableHead>
                <SortHeader field="summonerPrestige" label="Prestige" sortBy={sortBy} order={order} params={params} />
                <TableHead>Status/Role</TableHead>
                <TableHead>Admin Access</TableHead>
                <SortHeader field="roster" label="Roster" sortBy={sortBy} order={order} params={params} />
                <SortHeader field="createdAt" label="Joined" className="text-right" sortBy={sortBy} order={order} params={params} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {players.map((player) => (
                <TableRow key={player.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center space-x-2">
                      <Link href={`/player/${player.id}`}>
                        <Avatar className="h-8 w-8 hover:ring-2 hover:ring-primary transition-all">
                          <AvatarImage src={player.avatar || ""} />
                          <AvatarFallback><UserCircle className="h-5 w-5" /></AvatarFallback>
                        </Avatar>
                      </Link>
                      <div className="flex flex-col">
                        <Link 
                          href={`/player/${player.id}`} 
                          className="font-bold hover:underline hover:text-primary transition-colors"
                        >
                          {player.ingameName}
                        </Link>
                        <span className="text-[10px] text-muted-foreground font-mono truncate max-w-[120px]">{player.discordId}</span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {player.alliance ? (
                      <Badge variant="outline" className="font-normal border-primary/20 bg-primary/5">
                        {canAccess("alliances", user) ? (
                          <Link className="hover:underline" href={`/admin/alliances/${player.alliance.id}`}>{player.alliance.name}</Link>
                        ) : player.alliance.name}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">Unaffiliated</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col text-xs">
                        <span className="font-medium">S: {player.summonerPrestige?.toLocaleString() || "-"}</span>
                        <span className="text-muted-foreground text-[10px]">C: {player.championPrestige?.toLocaleString() || "-"}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                        {player.botUser?.isBotAdmin && (
                           <Badge className="bg-purple-500 text-white text-[10px] h-5 px-1.5">
                                Admin
                           </Badge>
                        )}
                        {player.isOfficer && (
                           <Badge variant="secondary" className="bg-amber-500/10 text-amber-300 border-amber-400/30 text-[10px] h-5 px-1.5">
                                Officer
                           </Badge>
                        )}
                        {player.isActive && <span className="text-xs text-emerald-300">Active</span>}
                        {!player.isActive && (
                           <Badge variant="outline" className="text-red-500 border-red-200 text-[10px] h-5 px-1.5">
                                Inactive
                           </Badge>
                        )}
                        {player.isTrustedUploader && (
                           <Badge variant="outline" className="text-blue-500 border-blue-200 text-[10px] h-5 px-1.5">
                                Trusted
                           </Badge>
                        )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {player.botUser ? (
                        <EditPermissionsDialog 
                            canGrantAdmin={user.isBotAdmin}
                            botUserId={player.botUser.id} 
                            initialPermissions={player.botUser.permissions} 
                            userName={player.ingameName}
                            isBotAdmin={player.botUser.isBotAdmin}
                        />
                    ) : (
                        <span className="text-xs text-muted-foreground">No linked account</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="font-mono text-xs">
                        {player._count.roster}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">
                    {new Date(player.createdAt).toLocaleDateString()}
                  </TableCell>
                </TableRow>
              ))}
              {players.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground h-24">
                    No users found matching your search criteria.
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

