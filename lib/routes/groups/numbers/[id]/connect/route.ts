import { NextResponse } from 'next/server';
import { connectNumber, disconnectNumber, getNumberRow, pairNumber, refreshNumber, syncGroups } from '@/lib/groups';
import { auditLinesAdmin, groupsError, groupsSession, handleGroupsError, numberGuard, sessionViewer } from '@/lib/groups-http';
import { canManageNumber, fullNumberControl } from '@/lib/groups-number-perms';
import { canSeeNumber } from '@/lib/groups-access';
import { getImportStatus, kickImport, reimport } from '@/lib/groups-import';
import { lineElsewhere, moveLineHere, olderTwins } from '@/lib/groups-line-twins';
import type { GroupsSession } from '@/lib/groups-http';
import type { NumberRow } from '@/lib/groups';

/** Dónde más está conectado el número de esta línea (para el diálogo del QR), o nada. */
async function elsewhereOf(s: GroupsSession, id: string) {
  const row = await getNumberRow(s.ws, id);
  if (!row) return {};
  const here = canManageNumber(s.manager, row) && fullNumberControl(s.manager, row);
  const elsewhere = await lineElsewhere(row as NumberRow, s.user.actingUser ?? s.user, here).catch(() => null);
  if (elsewhere) return { elsewhere };
  // Recién vinculada y el número ya tenía una línea caída en este workspace: el diálogo ofrece unirlas.
  if (!here) return {};
  const older = await olderTwins(row, (o) => canManageNumber(s.manager, o) && fullNumberControl(s.manager, o)).catch(() => []);
  return older.length ? { older } : {};
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Estado de la conexión (y el QR mientras espera el escaneo). La pantalla lo consulta cada pocos segundos. */
export async function GET(_req: Request, ctx: Ctx) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  // El QR vincula el número: solo lo ve quien administra la línea. Los demás ven el último estado guardado, sin consultar al proveedor.
  const row = await getNumberRow(s.ws, id);
  if (!row || !(await canSeeNumber(await sessionViewer(s), id))) return groupsError(404, 'not_found');
  // El QR solo con control completo: un admin de Lines en una línea ajena ve el estado guardado.
  if (!canManageNumber(s.manager, row) || !fullNumberControl(s.manager, row)) {
    const imp = await getImportStatus(s.ws, id);
    return NextResponse.json({ status: row.status, phone: row.phone || undefined, ...(imp ? { import: imp } : {}) });
  }
  try {
    const state = await refreshNumber(s.ws, id);
    const imp = await getImportStatus(s.ws, id);
    // Mientras la pantalla mira el progreso, la importación avanza sin esperar al cron (claim por fila: no se pisa).
    if (imp && (imp.status === 'queued' || imp.status === 'running')) await kickImport(id);
    // Recién vinculada y el mismo número ya estaba conectado en otra línea: el diálogo ofrece quedarse con una.
    return NextResponse.json({ ...state, import: imp, ...(state.status === 'connected' ? await elsewhereOf(s, id) : {}) });
  } catch (err) {
    return handleGroupsError(err);
  }
}

/** { action: 'connect' | 'disconnect' | 'sync' | 'import' | 'pair' | 'move_here' }. 'move_here' trae acá la conexión viva del mismo número que está en otra línea (en el mismo workspace, la une a esta; `twin`: cuál); 'connect' en una línea caída cuyo número está vivo en otra devuelve `elsewhere` sin abrir sesión, salvo con `force: true` (lib/groups-line-twins.ts). 'pair' con `phone`: el código para vincular desde el teléfono en vez del QR (después de 'connect'). Conectar registra el webhook en el proveedor. Con 'import', `perChat` son los últimos mensajes por chat (10 a 500); sin él o con 0 trae todo el historial que guardó el servidor de WhatsApp, en segundo plano. */
export async function POST(req: Request, ctx: Ctx) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  // Conectar, reconectar, traer grupos, importar o desconectar: admins, o el dueño de la línea con permiso para conectar números.
  const guard = await numberGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  const body = (await req.json().catch(() => ({}))) as { action?: string; phone?: unknown; force?: boolean; twin?: unknown };
  // Un admin de Lines en una línea ajena: solo traer grupos (queda en el registro). Desconectarla le cierra la
  // sesión al dueño, que es el único que la vuelve a vincular; eso, vincular de nuevo o importar historial lo hace
  // el dueño o un admin del workspace.
  if (!fullNumberControl(s.manager, guard)) {
    if (body.action !== 'sync') return groupsError(403, 'forbidden');
    await auditLinesAdmin(s, 'number.sync', { id });
  }
  try {
    if (body.action === 'disconnect') {
      await disconnectNumber(s.ws, id);
      return NextResponse.json({ status: 'disconnected' });
    }
    if (body.action === 'sync') return NextResponse.json(await syncGroups(s.ws, id));
    if (body.action === 'pair') return NextResponse.json(await pairNumber(s.ws, id, typeof body.phone === 'string' ? body.phone.slice(0, 40) : ''));
    // Reimportar chats y mensajes desde el historial del gateway (lo que ya está no se duplica).
    if (body.action === 'import') {
      const st = await reimport(s.ws, id, (body as { perChat?: number }).perChat);
      if (!st) return groupsError(400, 'import_unsupported');
      return NextResponse.json({ import: st });
    }
    // Traer acá la conexión viva del número que está en otra línea (lib/groups-line-twins.ts).
    if (body.action === 'move_here') {
      // `twin`: la línea nueva que pidió unirse a esta (la de antes); sin él, la conexión viva que haya.
      const twinId = typeof body.twin === 'string' && body.twin.length <= 64 ? body.twin : undefined;
      return NextResponse.json(await moveLineHere(s.ws, id, s.user.actingUser ?? s.user, { hereControl: true, origin: new URL(req.url).origin, twinId }));
    }
    // Caída y con el número conectado en otra línea: un QR nuevo dejaría dos conexiones. Primero se elige
    // (mover acá, borrar esta copia o, con `force`, vincular igual).
    if (guard.status !== 'connected' && body.force !== true) {
      const other = await elsewhereOf(s, id);
      if (other.elsewhere) return NextResponse.json({ status: guard.status, ...other });
    }
    const state = await connectNumber(s.ws, id, new URL(req.url).origin);
    return NextResponse.json({ ...state, ...(state.status === 'connected' ? await elsewhereOf(s, id) : {}) });
  } catch (err) {
    return handleGroupsError(err);
  }
}
