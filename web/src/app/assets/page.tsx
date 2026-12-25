import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isUserBotAdmin } from "@/lib/auth-helpers";
import { ArtworkBrowser } from "@/components/game-artwork/artwork-browser";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Asset Explorer | CereBro", robots: { index: false, follow: false } };
export default async function AssetsPage() {
  if (!await isUserBotAdmin()) redirect("/");
  return <Suspense fallback={<p className="p-8">Loading Asset Explorer…</p>}><ArtworkBrowser /></Suspense>;
}
