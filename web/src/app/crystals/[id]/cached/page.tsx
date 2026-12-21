import { notFound } from "next/navigation"
import { cachedCrystalIds } from "@/lib/crystal-page-cache"
import CrystalPage from "../page"

export { generateMetadata } from "../page"

// Force an anonymous layout (empty cookies and headers) even on a cold miss.
// Generate on first use so the build never needs live champion data.
export const dynamic = "force-static"
export const revalidate = 300
export function generateStaticParams() {
  return []
}

export default async function CachedCrystalPage({ params }: { params: Promise<{ id: string }> }) {
  if (!cachedCrystalIds.has((await params).id)) notFound()
  return CrystalPage({ params, searchParams: Promise.resolve({}) })
}
