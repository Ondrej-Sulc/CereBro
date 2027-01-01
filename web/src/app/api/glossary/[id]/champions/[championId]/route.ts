import { NextResponse } from 'next/server';
import { loadGlossaryChampion } from '@/lib/data/glossary-sources';
import logger from '@/lib/logger';

type Context = { params: Promise<{ id: string; championId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id, championId } = await params;
  try {
    const filters = Object.fromEntries(new URL(request.url).searchParams);
    const sources = await loadGlossaryChampion(id, championId, filters);
    if (!sources) return NextResponse.json({ error: 'Champion sources unavailable' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json(sources, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (error) {
    logger.error({ err: error }, 'Unable to load public glossary sources');
    return NextResponse.json({ error: 'Champion sources unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
