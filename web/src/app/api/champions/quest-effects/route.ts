import { NextResponse } from "next/server";
import { getRunEffectIndex } from "@/lib/explorer-quest-runs/effect-index";
import logger from "@/lib/logger";

export async function GET() {
  try {
    return NextResponse.json(await getRunEffectIndex(), {
      headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=900" },
    });
  } catch (error) {
    logger.error({ err: error }, "Unable to load public quest champion filters");
    return NextResponse.json({ error: "Champion filters are unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
