import { NextRequest, NextResponse } from "next/server"
import { revalidatePath, revalidateTag } from "next/cache"
import { prisma } from "@/lib/prisma"
import { requireBotAdmin } from "@/lib/auth-helpers"
import { ChampionImportError } from "@cerebro/core/services/mcocImportValidation"
import {
  importMcocGameStats,
  parseMcocGameStatsJson,
} from "@cerebro/core/services/mcocGameStatsImportService"
import { withRouteContext } from "@/lib/with-request-context"

export const runtime = "nodejs"
export const maxDuration = 120

const handleImport = withRouteContext(async (req: NextRequest) => {
  try {
    await requireBotAdmin("MANAGE_CHAMPIONS")
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
    throw error
  }

  try {
    const contentLength = Number(req.headers.get("content-length") ?? 0)
    if (contentLength > 25 * 1024 * 1024) {
      return NextResponse.json({ error: "JSON file is too large" }, { status: 413 })
    }

    const text = await req.text()
    if (!text.trim()) {
      return NextResponse.json({ error: "Empty JSON file" }, { status: 400 })
    }
    if (text.length > 25 * 1024 * 1024) {
      return NextResponse.json({ error: "JSON file is too large" }, { status: 413 })
    }

    const data = parseMcocGameStatsJson(text)
    const report = await importMcocGameStats(prisma, data, { write: true })

    revalidatePath("/admin/champions")
    revalidatePath("/champions/[slug]", "page")
    revalidateTag("champion-details", "default")
    revalidateTag("champion-details-shared", "default")
    return NextResponse.json(report)
  } catch (error) {
    if (error instanceof ChampionImportError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    throw error
  }
})

export async function POST(req: NextRequest) {
  // Let withRouteContext report unexpected failures before sanitizing the response.
  return handleImport(req).catch(() => NextResponse.json({ error: "Import failed" }, { status: 500 }))
}
