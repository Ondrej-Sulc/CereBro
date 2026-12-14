import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { rosterImageService } from "@cerebro/core/services/rosterImageService";
import logger from "@/lib/logger";
import { withRouteContext } from "@/lib/with-request-context";
import { activeDiagnosticIds, readDiagnostic } from "@/lib/roster-diagnostic-storage";
import { isSameRequestOrigin } from "@/lib/bounded-request";
import { createHash } from "node:crypto";
import { z } from "zod";

export const maxDuration = 60; // Allow longer timeout for processing

const diagnosticId = z.string().uuid();
const unavailable = {
    fileName: "Shared screenshot", success: false,
    error: "This shared screenshot is no longer available.",
};

export const POST = withRouteContext(async (req: NextRequest) => {
    // 1. Auth Check
    const session = await auth();
    if (!session?.user?.id) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const botUser = session.user.discordId
        ? await prisma.botUser.findUnique({
            where: { discordId: session.user.discordId }
          })
        : null;

    if (!botUser?.isBotAdmin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (!isSameRequestOrigin(req)) {
        return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }

    const formData = await req.formData();
    const inputs: (string | File)[] = [];
    const ids = new Set<string>();
    for (const [field, value] of formData) {
        if (field !== "images" && field !== "diagnosticIds") continue;
        // Already-open older tabs send a cached file. Ignore its bytes and
        // resolve the original ID through the same consent check.
        const legacy = typeof value !== "string" && /^diagnostic-(.+)\.webp$/i.exec(value.name);
        if (field === "images" && typeof value !== "string" && !legacy) {
            inputs.push(value);
            continue;
        }
        const id = diagnosticId.safeParse(legacy ? legacy[1] : field === "diagnosticIds" ? value : null);
        if (!id.success) return NextResponse.json({ error: "Invalid screenshot." }, { status: 400 });
        if (!ids.has(id.data)) inputs.push(id.data);
        ids.add(id.data);
    }

    if (inputs.length === 0) {
        return NextResponse.json({ error: "No files uploaded" }, { status: 400 });
    }

    const seen = new Set<string>();
    const results = await Promise.all(
        inputs.map(async (input) => {
            const fileName = typeof input === "string" ? unavailable.fileName : input.name;
            try {
                const bytes = typeof input === "string" ? await readDiagnostic(input) : await input.arrayBuffer();
                if (!bytes) return unavailable;
                const buffer = Buffer.from(new Uint8Array(bytes));
                const hash = createHash("sha256").update(buffer).digest("hex");
                if (seen.has(hash)) return { fileName, success: false, error: "Duplicate screenshot skipped." };
                seen.add(hash);
                const { grid, debugImage } = await rosterImageService.processBGView(buffer, { debugMode: true });
                return {
                    fileName,
                    debug: debugImage ? debugImage.toString("base64") : "",
                    success: true,
                    grid,
                };
            } catch (error) {
                logger.error({ reason: error instanceof Error ? error.name : "unknown" }, "Error processing debug screenshot");
                return {
                    fileName,
                    success: false,
                    error: "Could not process this screenshot. Please try again.",
                };
            }
        })
    );

    if (ids.size) {
        const active = await activeDiagnosticIds([...ids]);
        inputs.forEach((input, i) => {
            if (typeof input === "string" && !active.has(input)) results[i] = unavailable;
        });
    }
    return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
});
