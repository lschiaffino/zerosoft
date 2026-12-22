import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { FAVORITE_KINDS, listEntityFavorites, setEntityFavorite } from '@/lib/track-entity-favorites';
import { FAVORITE_KEY_RE, FAVORITE_ORDER_MAX } from '@/lib/track-favorite-order';
import { getFavoriteOrder, setFavoriteOrder } from '@/lib/track-favorite-order-db';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  kind: z.enum(FAVORITE_KINDS),
  id: z.string().min(1).max(100),
  favorite: z.boolean(),
});

const orderBody = z.object({
  /** Todas las claves de Favoritos (`issue:<id>`, `plan:<id>`, `view:<id>`...) en el orden del sidebar. */
  order: z.array(z.string().regex(FAVORITE_KEY_RE)).max(FAVORITE_ORDER_MAX),
});

/**
 * Projects, initiatives y cycles favoritos de la persona (sidebar de Track y la
 * estrella de cada página), y `order`: el orden de todos sus Favoritos en el sidebar.
 */
export async function GET() {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const [rows, order] = await Promise.all([listEntityFavorites(ctx.scope, ctx.actorId), getFavoriteOrder(ctx.actorId)]);
  return NextResponse.json({ rows, order });
}

/** Guardar el orden de Favoritos del sidebar ({ order: ['issue:<id>', 'plan:<id>', ...] }), por persona. */
export async function PATCH(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = orderBody.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  return NextResponse.json({ order: await setFavoriteOrder(ctx.actorId, parsed.data.order) });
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
