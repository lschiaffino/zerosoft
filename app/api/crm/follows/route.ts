import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { FOLLOW_ENTITIES, FOLLOW_MAX_IDS, isFollowEntity, isFollowing, setFollow, visibleFollowIds } from '@/lib/crm-follows';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const followSchema = z.object({
  entity: z.enum(FOLLOW_ENTITIES),
  ids: z.array(z.string().min(1).max(64)).min(1).max(FOLLOW_MAX_IDS),
  /** true = seguir; false = dejar de seguir. */
  follow: z.boolean(),
});

/** ¿La persona sigue el registro? `?entity=contact|company|deal|lead&id=…` (404 si no lo ve). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const entity = req.nextUrl.searchParams.get('entity');
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!isFollowEntity(entity) || !id) return crmError(400, 'invalid_input');
  const [visible] = await visibleFollowIds(user.id, entity, [id], await sessionScope(user));
  if (!visible) return notFound();
  return NextResponse.json({ entity, id, following: await isFollowing(user.id, realUserId(user), { entity, id }) });
}

/**
 * Seguir o dejar de seguir registros (la ficha manda uno; la tabla, los
 * elegidos). Solo cuenta los que la persona ve: los demás se ignoran, y si no
 * ve ninguno responde 404 como si no existieran.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = followSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { entity, ids, follow } = parsed.data;
  const visible = await visibleFollowIds(user.id, entity, ids, await sessionScope(user));
  if (!visible.length) return notFound();
  const count = await setFollow(user.id, realUserId(user), entity, visible, follow);
  return NextResponse.json({ entity, following: follow, count });
}
