import { AdminHeader } from "../components/admin-header"
import { StatusLinks } from "../components/status-links"
import { Refresh } from "../components/refresh"
import { redirect } from "next/navigation"
import type { Metadata } from "next";
import Link from "next/link";
import { DuelStatus } from "@prisma/client";
import { Search } from "lucide-react";
import { ensureAdmin } from "../actions";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DuelImportPanel } from "./duel-import-panel";
import { DuelTableClient, DuelTableRow } from "./duel-table-client";
import {
  buildDuelWhere,
  DUEL_PAGE_SIZE,
  duelSourceOptions,
  duelStatusOptions,
  getDuelPage,
  getDuelSourceFilter,
  getDuelStatusFilter,
  normalizeDuelFilter,
} from "./filters";

export const metadata: Metadata = {
  title: "Duel Management - CereBro",
  description: "Import, review, and bulk manage community duel targets.",
};

export const dynamic = "force-dynamic";

interface AdminDuelsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getSingleParam(searchParams: Record<string, string | string[] | undefined>, key: string) {
  const value = searchParams[key];
  return Array.isArray(value) ? value[0] : value;
}

function buildFilterHref(status: string, source: string, q: string) {
  const params = new URLSearchParams();
  params.set("status", status);
  params.set("source", source);
  if (q) params.set("q", q);
  return `/admin/duels?${params.toString()}`;
}

const statusLabels: Record<DuelStatus, string> = {
  ACTIVE: "Active",
  SUGGESTED: "Suggested",
  OUTDATED: "Outdated",
  ARCHIVED: "Archived",
};

export default async function AdminDuelsPage({ searchParams }: AdminDuelsPageProps) {
  await ensureAdmin("MANAGE_CHAMPIONS");

  const resolvedSearchParams = await searchParams;
  const filter = normalizeDuelFilter({
    status: getDuelStatusFilter(getSingleParam(resolvedSearchParams, "status")),
    source: getDuelSourceFilter(getSingleParam(resolvedSearchParams, "source")),
    q: getSingleParam(resolvedSearchParams, "q"),
  });
  const page = getDuelPage(getSingleParam(resolvedSearchParams, "page"));
  const where = buildDuelWhere(filter);

  const [duels, total, statusCounts, champions] = await Promise.all([
    prisma.duel.findMany({
      where,
      include: {
        champion: {
          select: { id: true, name: true },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * DUEL_PAGE_SIZE,
      take: DUEL_PAGE_SIZE,
    }),
    prisma.duel.count({ where }),
    prisma.duel.groupBy({
      by: ["status"],
      where: buildDuelWhere({ ...filter, status: "all" }),
      _count: true,
    }),
    prisma.champion.findMany({
      where: { isPlayable: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const countByStatus = new Map(statusCounts.map((item) => [item.status, item._count]));
  const pageCount = Math.max(1, Math.ceil(total / DUEL_PAGE_SIZE));
  if (page > pageCount) redirect(buildFilterHref(filter.status, filter.source, filter.q) + "&page=" + pageCount)
  const tableRows: DuelTableRow[] = duels.map((duel) => ({
    id: duel.id,
    playerName: duel.playerName,
    rank: duel.rank,
    source: duel.source,
    status: duel.status,
    submittedByDiscordId: duel.submittedByDiscordId,
    createdAt: duel.createdAt.toISOString(),
    updatedAt: duel.updatedAt.toISOString(),
    champion: duel.champion,
  }));

  return (
    <div className="space-y-6">
      <AdminHeader id="duels"><Refresh /></AdminHeader>
      <details className="group rounded-xl border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-cyan-200">Import targets from CSV</summary>
        <DuelImportPanel />
      </details>

      <div className="space-y-3">
        <StatusLinks active={filter.status} options={duelStatusOptions.map(status => ({
          value: status,
          label: status === "all" ? "All" : statusLabels[status],
          count: status === "all" ? statusCounts.reduce((sum, item) => sum + item._count, 0) : countByStatus.get(status) ?? 0,
          href: buildFilterHref(status, filter.source, filter.q),
        }))} />
        <form key={JSON.stringify(filter)} className="grid gap-2 sm:grid-cols-[minmax(0,160px)_minmax(0,1fr)_auto_auto]" action="/admin/duels">
          <input type="hidden" name="status" value={filter.status} />
          <select
            name="source" aria-label="Duel source"
            defaultValue={filter.source}
            className="h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            {duelSourceOptions.map((source) => (
              <option key={source} value={source}>
                {source === "all" ? "All Sources" : source === "CEREBRO" ? "CereBro" : source}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q" type="search" aria-label="Search duel targets"
              defaultValue={filter.q}
              placeholder="Search champion, player, rank, or Discord ID"
              className="pl-9"
            />
          </div>
          <Button type="submit">Filter</Button>
          <Button asChild variant="outline">
            <Link href="/admin/duels">Reset</Link>
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="outline">{total.toLocaleString()} matching</Badge>
        </div>
      </div>

      <DuelTableClient
        key={JSON.stringify(filter)}
        duels={tableRows}
        champions={champions}
        filter={filter}
        total={total}
        page={page}
        pageCount={pageCount}
      />
    </div>
  );
}
