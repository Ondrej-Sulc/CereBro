import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isUserBotAdmin } from "@/lib/auth-helpers";
import { ArtworkBrowser } from "@/components/game-artwork/artwork-browser";
import { catalogPublished } from "@/lib/game-artwork/catalog-access";
import { popularArtwork } from "@/lib/game-artwork/popular";
import items from "@/lib/game-artwork/curated.json";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Asset Explorer | CereBro", robots: { index: false, follow: false } };

export default async function AssetsPage() {
  const admin = await isUserBotAdmin();
  if (!catalogPublished() && !admin) redirect("/");
  return <Suspense fallback={<p className="p-8">Loading Asset Explorer…</p>}>
    <ArtworkBrowser items={items} admin={admin} popular={popularArtwork.top()} />
  </Suspense>;
}
