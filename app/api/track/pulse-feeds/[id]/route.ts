import { NextResponse } from 'next/server';
import { planningContext } from '@/lib/track-planning-http';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';
import { limitWrites } from '@/lib/write-limit';
import { planningClosed } from '@/lib/track-plans';
import { deletePulseFeed, pulseFeedSchema, updatePulseFeed } from '@/lib/track-pulse-feeds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

type Params = { params: Promise<{ id: string }> };

/** Renombrar o cambiar las fuentes de un feed propio (solo los de la persona, en el workspace activo). */
export async function PATCH(req: Request, { params }: Params) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (await planningClosed(ctx.scope)) return trackError(403, 'forbidden');
  const limited = await limitWrites('track', ctx.actorId);
  if (limited) return limited;
  const { id } = await params;
  const parsed = pulseFeedSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await updatePulseFeed(ctx.scope, ctx.actorId, id, parsed.data);
  if (!res.ok) return res.error === 'not_found' ? notFound() : trackError(400, res.error);
  return NextResponse.json({ feed: res.feed }, { headers: NO_STORE });
}

/** Borrar un feed propio: solo el feed, los updates quedan. */
export async function DELETE(_req: Request, { params }: Params) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const limited = await limitWrites('track', ctx.actorId);
  if (limited) return limited;
  const { id } = await params;
  if (!(await deletePulseFeed(ctx.scope, ctx.actorId, id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
