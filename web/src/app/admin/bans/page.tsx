import { AdminHeader } from "../components/admin-header"
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import AdminBansManagerClient from "@/components/admin/admin-bans-manager-client";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getCachedChampionOptions } from "@/lib/data/champions";
import { SeasonBanWithChampion } from "@cerebro/core/data/war-planning/types";
import { ensureAdmin } from "../actions";

export const metadata: Metadata = {
  title: "Season Bans - CereBro",
  description:
    "Configure champion bans for specific seasons and tier ranges.",
};

export default async function AdminBansPage() {
  await ensureAdmin("MANAGE_WAR_CONFIG");

  const bans = await prisma.seasonBan.findMany({
    orderBy: [{ season: 'desc' }, { minTier: 'asc' }],
    include: {
        champion: {
            select: {
                id: true,
                name: true,
                images: true
            }
        }
    }
  });

  const options = await getCachedChampionOptions();
  const champions = options.map(({ id, name, class: championClass, images }) => ({
    id,
    name,
    class: championClass,
    images: {
      p_64: getChampionImageUrlOrPlaceholder(images, "64"),
      p_128: getChampionImageUrlOrPlaceholder(images, "128"),
    },
  }));

  return (
    <div className="space-y-5">
      <AdminHeader id="bans" />
      <AdminBansManagerClient initialBans={bans as unknown as SeasonBanWithChampion[]} champions={champions} />
    </div>
  );
}
