import { NextResponse } from 'next/server';
import { deleteNumber, getNumberRow, listNumbers, toNumberDto, updateNumber, webhookUrlFor } from '@/lib/groups';
import { auditLinesAdmin, groupsError, groupsSession, handleGroupsError, numberGuard, readJson, sessionViewer, str, strArr } from '@/lib/groups-http';
import { canSeeNumber } from '@/lib/groups-access';
import { setLineAccess } from '@/lib/groups-lines';
import { canManageNumber, fullNumberControl } from '@/lib/groups-number-perms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Una línea con la URL de su webhook (solo la ve quien la administra: lleva el secreto). */
export async function GET(req: Request, ctx: Ctx) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const row = await getNumberRow(s.ws, id);
  if (!row || !(await canSeeNumber(await sessionViewer(s), id))) return groupsError(404, 'not_found');
  const manage = canManageNumber(s.manager, row);
  const full = manage && fullNumberControl(s.manager, row);
  // El webhook lleva el secreto de la línea: solo con control completo (no un admin de Lines en una ajena).
  return NextResponse.json({ ...toNumberDto(row), ...(full ? {} : { settings: {} }), canManage: manage, fullControl: full, webhookUrl: full ? webhookUrlFor(row, new URL(req.url).origin) : null });
}

/**
 * Nombre, color, credenciales y con quién se comparte. Admins, en cualquier línea;
 * un member con permiso para conectar números, en las suyas. Cambiar el dueño
 * y el grupo de líneas (`groupId`) es solo de admins.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const row = await numberGuard(s, id);
  if (row instanceof NextResponse) return row;
  const body = await readJson(req);
  if ('ownerId' in body && !s.isAdmin) {
    const next = typeof body.ownerId === 'string' && body.ownerId ? body.ownerId : null;
    if (next !== (row.owner_id ?? null)) return groupsError(403, 'forbidden');
  }
  // El grupo decide quién ve la línea (lib/groups-line-groups.ts): lo cambia un admin.
  if ('groupId' in body && !s.isAdmin) return groupsError(403, 'forbidden');
  // Un admin de Lines administra las líneas que ve, pero con quién se comparte una línea ajena lo decide su
  // dueño o un admin del workspace: si no, podría abrirle a otros (o a sí mismo) chats que hoy no ven.
  const others = !s.isAdmin && s.manager.linesAdmin && row.owner_id !== s.me;
  if (others && ('visibility' in body || 'personIds' in body || 'teamIds' in body)) return groupsError(403, 'forbidden');
  // Ni el servidor ni las credenciales de una línea ajena: con un servidor propio se llevaría la clave guardada.
  if (others && 'config' in body) return groupsError(403, 'forbidden');
  try {
    const config = body.config && typeof body.config === 'object' ? (body.config as Record<string, unknown>) : undefined;
    if ('groupId' in body) {
      const { setNumberLineGroup } = await import('@/lib/groups-line-groups');
      await setNumberLineGroup(s.ws, id, typeof body.groupId === 'string' && body.groupId ? body.groupId.slice(0, 100) : null);
    }
    if (others) await auditLinesAdmin(s, 'number.update', { id, fields: Object.keys(body).slice(0, 10) });
    const res = await updateNumber(s.ws, id, { name: str(body.name, 80), config, ...('color' in body ? { color: body.color ?? '' } : {}) });
    // Dueño y visibilidad: se guardan aparte, con las mismas validaciones del workspace.
    const hasAccess = 'ownerId' in body || 'visibility' in body || 'personIds' in body || 'teamIds' in body;
    if (hasAccess) {
      await setLineAccess(s.ws, id, {
        ...('ownerId' in body && s.isAdmin ? { ownerId: typeof body.ownerId === 'string' && body.ownerId ? body.ownerId : null } : {}),
        ...('visibility' in body ? { visibility: body.visibility === 'restricted' ? 'restricted' : body.visibility === 'all' ? 'all' : ('invalid' as 'all') } : {}),
        ...('personIds' in body ? { personIds: strArr(body.personIds, 200) } : {}),
        ...('teamIds' in body ? { teamIds: strArr(body.teamIds, 100) } : {}),
      });
      const after = (await listNumbers(s.ws, await sessionViewer(s))).find((n) => n.id === id);
      if (after) {
        const manage = canManageNumber(s.manager, after);
        return NextResponse.json({ ...after, canManage: manage, fullControl: manage && fullNumberControl(s.manager, { owner_id: after.ownerId }) });
      }
      return NextResponse.json(res);
    }
    return NextResponse.json({ ...res, canManage: true, fullControl: fullNumberControl(s.manager, row) });
  } catch (err) {
    return handleGroupsError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const row = await numberGuard(s, id);
  if (row instanceof NextResponse) return row;
  // Borrar una línea borra todos sus chats, también los que quien borra no ve: solo su dueño o un admin.
  if (!fullNumberControl(s.manager, row)) return groupsError(403, 'forbidden');
  try {
    const ok = await deleteNumber(s.ws, id);
    return ok ? NextResponse.json({ ok: true }) : groupsError(404, 'not_found');
  } catch (err) {
    return handleGroupsError(err);
  }
}
