import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { ARCHIVE_LIMIT, parseArchiveFilters } from "@/lib/war-archive-filters";
import { archiveWhere } from "@/lib/war-archive-query";

export async function GET(request: Request) {
  const viewer = await getUserPlayerWithAlliance();
  const filters = parseArchiveFilters(new URL(request.url).searchParams);
  // Only count the rows that can actually be displayed.
  const count = await prisma.warFight.count({ where: archiveWhere(filters, viewer), take: ARCHIVE_LIMIT });
  return Response.json({ count }, { headers: { "Cache-Control": "private, no-store" } });
}
