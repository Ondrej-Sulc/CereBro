import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

// Only send the video ID to YouTube. Never fetch the URL pasted into the form.
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !/^[\w-]{11}$/.test(body.id)) {
    return NextResponse.json({ title: null }, { status: 400 });
  }
  // Discord upload sessions work without a web login. Edits use the web session.
  const allowed = typeof body.token === "string" && body.token
    ? await prisma.uploadToken.findFirst({
        where: { token: body.token, expiresAt: { gt: new Date() } }, select: { id: true },
      })
    : (await auth())?.user?.id;
  if (!allowed) return NextResponse.json({ title: null }, { status: 401 });
  const endpoint = new URL("https://www.youtube.com/oembed");
  endpoint.searchParams.set("url", `https://www.youtube.com/watch?v=${body.id}`);
  endpoint.searchParams.set("format", "json");
  try {
    const response = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(4500), cache: "no-store" });
    const data = response.ok ? await response.json() : null;
    return NextResponse.json({ title: typeof data?.title === "string" ? data.title.slice(0, 200) : null });
  } catch {
    return NextResponse.json({ title: null });
  }
}
