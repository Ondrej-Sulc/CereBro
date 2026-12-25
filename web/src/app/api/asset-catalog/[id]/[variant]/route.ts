import { serveCatalogImage } from "@/lib/game-artwork/catalog-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string; variant: string }> }) {
  const { id, variant } = await context.params;
  return serveCatalogImage(request, id, variant);
}
export const HEAD = GET;
