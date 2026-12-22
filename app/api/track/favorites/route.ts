import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { FAVORITE_KINDS, listEntityFavorites, setEntityFavorite } from '@/lib/track-entity-favorites';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  kind: z.enum(FAVORITE_KINDS),
  id: z.string().min(1).max(100),
  favorite: z.boolean(),
});

/** Projects e initiatives favoritos de la persona (sidebar de Track y la estrella de cada página). */
export async function GET() {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  return NextResponse.json({
    rows: await listEntityFavorites(ctx.scope, ctx.actorId),
  });
}

/** Marcar ({ kind, id, favorite: true }) o sacar un project o initiative de favoritos. */
export async function PUT(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const { kind, id, favorite } = parsed.data;
  const result = await setEntityFavorite(kind, id, ctx.scope, ctx.actorId, favorite);
  if (result === null) return notFound();
  return NextResponse.json({ favorite: result });
}
