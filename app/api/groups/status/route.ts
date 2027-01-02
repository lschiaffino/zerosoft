import { NextResponse } from 'next/server';
import { getNumberRow, listNumbers, providerFor } from '@/lib/groups';
import { groupsError, groupsSession, handleGroupsError, readJson, sessionViewer, str, strArr } from '@/lib/groups-http';
import { maskChatName, type GroupsViewer } from '@/lib/groups-access';
import { lineLabelText } from '@/lib/line-label';
import { listStatuses, markStatusesViewed, storeOwnTextStatus } from '@/lib/wa-statuses';
import { statusBg, STATUS_TEXT_MAX, type StatusList } from '@/lib/wa-statuses-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Con los teléfonos ocultos, el nombre y el id de quien publicó salen enmascarados (como en los chats). */
function masked(list: StatusList, viewer: GroupsViewer): StatusList {
  if (!viewer.mask) return list;
  const m = (p: StatusList['recent'][number]) => ({ ...p, name: maskChatName(viewer, p.name), author: '' });
  return { mine: list.mine, recent: list.recent.map(m), viewed: list.viewed.map(m) };
}

/**
 * Lines › Estados: los estados de WhatsApp (historias de 24 h) de las líneas que quien pide ve (lib/wa-statuses.ts),
 * y las líneas donde puede publicar uno de texto.
 */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const viewer = await sessionViewer(s);
  const numbers = await listNumbers(s.ws, viewer);
  const list = await listStatuses('lines', numbers.map((n) => n.id), '');
  return NextResponse.json({
    list: masked(list, viewer),
    lines: viewer.restricted || s.user.role === 'guest' ? [] : numbers.filter((n) => n.status === 'connected').map((n) => ({ id: n.id, name: lineLabelText({ name: n.name, phone: n.phone, status: 'connected' }) || n.id })),
  });
}

/**
 * { action: 'seen', ids } marca como vistos esos estados. { action: 'post', numberId, text, bg } publica un estado de
 * texto desde esa línea para todos sus contactos (solo Evolution y el WhatsApp falso: si no, 409 unsupported).
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const viewer = await sessionViewer(s);
  const body = await readJson(req);
  const numbers = await listNumbers(s.ws, viewer);
  if (body.action === 'seen') {
    const changed = await markStatusesViewed('lines', numbers.map((n) => n.id), strArr(body.ids, 100));
    return NextResponse.json({ ok: true, changed });
  }
  if (body.action !== 'post') return groupsError(400, 'invalid_input');
  if (viewer.restricted || s.user.role === 'guest') return groupsError(403, 'forbidden');
  const text = (str(body.text, STATUS_TEXT_MAX + 1) ?? '').trim();
  if (!text || text.length > STATUS_TEXT_MAX) return groupsError(400, 'invalid_input');
  const numberId = str(body.numberId, 80) ?? '';
  if (!numbers.some((n) => n.id === numberId)) return groupsError(404, 'not_found');
  const row = await getNumberRow(s.ws, numberId);
  if (!row) return groupsError(404, 'not_found');
  try {
    const provider = providerFor(row);
    if (!provider.postTextStatus) return groupsError(409, 'unsupported');
    const bg = statusBg(body.bg);
    const { providerMessageId } = await provider.postTextStatus(text, bg);
    await storeOwnTextStatus('lines', { accountId: row.id, scopeId: s.ws }, providerMessageId, text, bg);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return handleGroupsError(err);
  }
}
