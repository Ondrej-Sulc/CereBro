// Deployment probe only. No session lookup or artwork dependency on the web tier.
export const dynamic = "force-dynamic";

export function GET() {
  return new Response("ready", { headers: { "Cache-Control": "no-store" } });
}
