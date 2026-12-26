import { redirect } from "next/navigation";
import { isUserBotAdmin } from "@/lib/auth-helpers";

export const dynamic = "force-dynamic";

// Keep bookmarked searches and open inspectors in the unified explorer.
export default async function LegacyLibrary({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  if (!await isUserBotAdmin()) redirect("/");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) {
    if (typeof value === "string" && value) params.set(key === "family" ? "usage" : key, value);
  }
  redirect(params.size ? `/assets?${params}` : "/assets");
}
