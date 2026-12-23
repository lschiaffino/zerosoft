import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { FAVORITE_KINDS, listEntityFavorites, setEntityFavorite } from '@/lib/track-entity-favorites';
import { FAVORITE_KEY_RE, FAVORITE_ORDER_MAX } from '@/lib/track-favorite-order';
import { getFavoriteFolders, getFavoriteOrder, setFavoriteFolders, setFavoriteOrder } from '@/lib/track-favorite-order-db';
import { FOLDER_ID_RE, FOLDER_MAX, FOLDER_NAME_MAX } from '@/lib/track-favorite-folders';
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
  /** Carpetas de Favoritos (`folder:<id>` en `order` marca su lugar). Sin este campo no cambian. */
  folders: z
    .array(
      z.object({
        id: z.string().regex(FOLDER_ID_RE),
        name: z.string().trim().min(1).max(FOLDER_NAME_MAX),
        keys: z.array(z.string().regex(FAVORITE_KEY_RE)).max(FAVORITE_ORDER_MAX),
      }),
    )
    .max(FOLDER_MAX)
    .optional(),
});

/**
 * Projects, initiatives y cycles favoritos de la persona (sidebar de Track y la
 * estrella de cada página), `order`: el orden de todos sus Favoritos en el sidebar,
 * y `folders`: sus carpetas de Favoritos.
 */
export async function GET() {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const [rows, order, folders] = await Promise.all([
    listEntityFavorites(ctx.scope, ctx.actorId, ctx.user),
    getFavoriteOrder(ctx.actorId),
    getFavoriteFolders(ctx.actorId),
  ]);
  return NextResponse.json({ rows, order, folders });
}

/**
 * Guardar el orden de Favoritos del sidebar ({ order: ['issue:<id>', 'folder:<id>', ...] })
 * y, si vienen, sus carpetas ({ folders: [{ id, name, keys }] }), por persona.
 */
export async function PATCH(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = orderBody.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const folders = parsed.data.folders ? await setFavoriteFolders(ctx.actorId, parsed.data.folders) : await getFavoriteFolders(ctx.actorId);
  return NextResponse.json({ order: await setFavoriteOrder(ctx.actorId, parsed.data.order), folders });
}

/** Marcar ({ kind, id, favorite: true }) o sacar de favoritos un project, initiative, cycle, label o documento. */
export async function PUT(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const { kind, id, favorite } = parsed.data;
  const result = await setEntityFavorite(kind, id, ctx.scope, ctx.actorId, favorite, ctx.user);
  if (result === null) return notFound();
  return NextResponse.json({ favorite: result });
}
