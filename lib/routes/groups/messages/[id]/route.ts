import { NextResponse } from 'next/server';
import { getMessageRow } from '@/lib/groups';
import { runMessageAction, runMessageDelete } from '@/lib/groups-message-actions';
import { chatGuard, groupsError, groupsSession, handleGroupsError, readJson } from '@/lib/groups-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Acciones sobre un mensaje (lib/groups-message-actions.ts: reaccionar, editar, fijar, reenviar, votar...). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const target = await getMessageRow(s.ws, id);
  if (!target) return groupsError(404, 'not_found');
  const guard = await chatGuard(s, target.chat_id);
  if (guard instanceof NextResponse) return guard;
  const b = await readJson(req);
  try {
    const r = await runMessageAction(s, guard.viewer, id, b);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    return handleGroupsError(err);
  }
}

/** Borra una nota, o un mensaje propio para todos en WhatsApp (queda marcado como borrado). */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const target = await getMessageRow(s.ws, id);
  if (!target) return groupsError(404, 'not_found');
  const guard = await chatGuard(s, target.chat_id);
  if (guard instanceof NextResponse) return guard;
  try {
    return NextResponse.json(await runMessageDelete(s, guard.viewer, id));
  } catch (err) {
    return handleGroupsError(err);
  }
}
