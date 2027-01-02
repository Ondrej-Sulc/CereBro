import { NextRequest, NextResponse } from "next/server"
import { revalidatePath, revalidateTag } from "next/cache"
import { prisma } from "@/lib/prisma"
import { requireBotAdmin } from "@/lib/auth-helpers"
import { ChampionImportError, readImportJson } from "@cerebro/core/services/mcocImportValidation"
import {
  importMcocAbilityCurves,
  parseMcocAbilityCurvesJson,
} from "@cerebro/core/services/mcocAbilityCurvesImportService"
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
      return NextResponse.json({ error: "JSON payload is too large" }, { status: 413 })
    }

    const payload = readImportJson(await req.text(), "ability curves payload")
    if (!payload || typeof payload !== "object" || !("curves" in payload) || !payload.curves) {
      return NextResponse.json({ error: "mcoc_ability_curves.json is required" }, { status: 400 })
    }

    const curves = parseMcocAbilityCurvesJson(JSON.stringify(payload.curves))
    const report = await importMcocAbilityCurves(prisma, curves, { write: true })

    revalidatePath("/admin/champions")
    revalidatePath("/champions/[slug]", "page")
    revalidateTag("champion-details", "default")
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
