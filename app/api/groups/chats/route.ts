import { NextResponse } from 'next/server';
import { CHAT_FILTERS, listChats, type ChatFilter, type ChatQuery, type PropertyFilter } from '@/lib/groups';
import { getSavedList, listQuery } from '@/lib/groups-org';
import { z } from 'zod';
import { groupsError, groupsSession, handleGroupsError, lineGuard, pageLocale, sessionViewer, type GroupsSession } from '@/lib/groups-http';
import { invalidInput, limitWrites } from '@/lib/write-limit';
import { conditionalJson } from '@/lib/etag';
import { parseHubspotFilterParam } from '@/lib/groups-hubspot-shared';
import { linesFiltersFromParam, parseLinesFilters } from '@/lib/groups-filters';
import { speedTimer } from '@/lib/speed/collector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ?props=[{"key":"plan","op":"is","value":"Pro"}] → filtros válidos. */
function parseProps(raw: string | null): PropertyFilter[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .slice(0, 10)
      .map((p) => (p ?? {}) as Record<string, unknown>)
      .map((p) => ({
        key: String(p.key ?? ''),
        op: (['is', 'set', 'unset'].includes(String(p.op)) ? p.op : 'is') as PropertyFilter['op'],
        value: p.value == null ? undefined : String(p.value),
      }));
  } catch {
    return [];
  }
}

/**
 * Bandeja: chats y grupos con filtros (sin leer, sin responder, míos,
 * etiqueta, asignado, equipo, propiedades, vinculados a HubSpot con
 * ?hubspot=linked|unlinked, por propiedades de la empresa de HubSpot con
 * ?hs=[{"name":"industry","op":"any_of","values":["RETAIL"]}]; operadores is,
 * is_not, contains, gt, lt, any_of, none_of, empty, not_empty) y búsqueda en mensajes. Los fijados
 * van primero. ?list=<id> aplica
 * una lista guardada (los demás parámetros se suman encima). ?f=<JSON> son
 * los filtros del panel de la bandeja (lib/groups-filters.ts): varias opciones
 * por campo (se suman) y campos que se cruzan; ?tz= (minutos al este de UTC)
 * dice dónde empieza "hoy" para los filtros por fecha.
 * Paginado: con ?cursor= (vacío para la primera página) responde
 * { rows, next, pinned }: `next` es el cursor de la página que sigue (null si
 * no hay más) y `pinned`, cuántos fijados vienen adelante en la primera página
 * (no cuentan para ?limit=, hasta 1000); así se recorre toda la historia sin
 * saltear ni repetir chats. Sin
 * ?cursor=, ?limit= y ?offset= con { rows, total }. ?meta=0 deja afuera lo
 * que acompaña a la lista (importaciones, no leídos, archivados, líneas
 * caídas). Con If-None-Match y sin cambios responde 304.
 * Cubrir una línea: ?number=<línea>&ofolder=<id> trae los chats de esa línea que su dueña puso en esa carpeta
 * personal suya; 404 si quien pide no ve la línea o la carpeta no es de su dueña (lib/groups-cover.ts).
 */
export async function GET(req: Request) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('lines.list');
  return (async () => {
    const s = await groupsSession();
    if (s instanceof NextResponse) return s;
    const p = new URL(req.url).searchParams;
    let base: ChatQuery = {};
    const listId = p.get('list');
    if (listId) {
      const list = await getSavedList(s.ws, s.me, listId);
      if (!list) return groupsError(404, 'not_found');
      base = listQuery(list.filters);
    }
    const filter = (CHAT_FILTERS as readonly string[]).includes(p.get('filter') ?? '') ? (p.get('filter') as ChatFilter) : undefined;
    const kind = p.get('kind') === 'group' || p.get('kind') === 'dm' ? (p.get('kind') as 'group' | 'dm') : undefined;
    const props = parseProps(p.get('props'));
    const labels = (p.get('labels') ?? '').split(',').filter(Boolean);
    const hubspot = p.get('hubspot') === 'linked' || p.get('hubspot') === 'unlinked' ? (p.get('hubspot') as 'linked' | 'unlinked') : undefined;
    // Los filtros del panel de la bandeja (?f=) se suman a los de la lista guardada; los parámetros sueltos de siempre siguen valiendo.
    const panel = p.get('f') ? linesFiltersFromParam(p.get('f')) : null;
    const filters = panel || base.filters ? parseLinesFilters({ ...base.filters, ...panel }) : undefined;
    const tz = Number(p.get('tz'));
    const paged = p.has('cursor');
    const viewer = await sessionViewer(s);
    // Cubrir una línea: ?number=<línea>&ofolder=<carpeta personal de su dueña>. Sin acceso a la línea, o si la
    // carpeta no es de su dueña, 404 (lib/groups-cover.ts).
    const ofolder = p.get('ofolder')?.slice(0, 100);
    let ownerFolder: ChatQuery['ownerFolder'];
    if (ofolder) {
      const { ownerFolderScope } = await import('@/lib/groups-cover');
      const scope = await ownerFolderScope(viewer, p.get('number')?.slice(0, 100) ?? '', ofolder);
      if (!scope) return groupsError(404, 'not_found');
      ownerFolder = scope;
    }
    const withMeta = p.get('meta') !== '0';
    // "Chats bloqueados" (?locked=1): solo con la carpeta abierta con el PIN en este navegador (lib/chat-lock.ts).
    const locked = p.get('locked') === '1';
    if (locked) {
      const { chatLockOpen } = await import('@/lib/chat-lock-http');
      if (!(await chatLockOpen(s.me))) return groupsError(423, 'locked');
    }
    const { activeImports, kickImport } = await import('@/lib/groups-import');
    const { countUnreadChats, countArchivedChats, countHiddenChats, droppedNumbers, delayedNumbers, archiveBrokenNumbers } = await import('@/lib/groups');
    const { hubspotConnected } = await import('@/lib/groups-hubspot');
    // La lista y lo que la acompaña van juntos: ninguna consulta espera a la otra.
    const { lockedCount } = await import('@/lib/chat-lock');
    const [res, imports, unreadChats, archived, dropped, hubspotOn, hidden, delayed, lockedChats, archiveBroken] = await Promise.all([
      listChats(s.ws, s.me, {
        ...base,
        locale: pageLocale(req),
        filter: filter && filter !== 'all' ? filter : (base.filter ?? 'all'),
        q: p.get('q') || panel?.q || base.q || '',
        filters,
        tzOffsetMin: Number.isFinite(tz) ? tz : 0,
        labelId: p.get('label') || undefined,
        labelIds: labels.length ? labels : base.labelIds,
        assignee: p.get('assignee') || base.assignee,
        props: [...(base.props ?? []), ...props],
        teamId: p.get('team') || base.teamId,
        numberId: p.get('number') || base.numberId,
        lineGroupId: p.get('linegroup')?.slice(0, 100) || undefined,
        folderId: ownerFolder ? undefined : p.get('folder') || base.folderId,
        ownerFolder,
        ownerId: p.get('owner') || base.ownerId,
        kind: kind ?? base.kind,
        hubspot: hubspot ?? panel?.hubspot ?? base.hubspot,
        hsProps: [...(panel?.hsProps ?? base.hsProps ?? []), ...parseHubspotFilterParam(p.get('hs'))],
        limit: Number(p.get('limit')) || 50,
        offset: Number(p.get('offset')) || 0,
        viewer,
        archived: p.get('archived') === '1',
        hidden: p.get('hidden') === '1',
        locked,
        ...(paged ? { cursor: p.get('cursor') ?? '', count: false } : {}),
      }),
      // Importación en curso al conectar un número: la bandeja muestra el progreso.
      withMeta ? activeImports(s.ws, viewer).catch(() => []) : Promise.resolve([]),
      withMeta ? countUnreadChats(s.ws, viewer).catch(() => 0) : Promise.resolve(0),
      withMeta ? countArchivedChats(s.ws, viewer).catch(() => ({ total: 0, unread: 0 })) : Promise.resolve({ total: 0, unread: 0 }),
      // Líneas que se cayeron (tenían chats y ya no están conectadas): aviso para reconectar.
      // Si el número está conectado en otra línea (otro workspace), el aviso lo dice en vez de pedir el QR (lib/groups-line-twins.ts).
      withMeta ? droppedWithElsewhere(s, droppedNumbers(s.ws, viewer)).catch(() => []) : Promise.resolve([]),
      // Con HubSpot conectado, la bandeja ofrece el filtro "Vinculados a HubSpot".
      withMeta ? hubspotConnected(s.ws).catch(() => false) : Promise.resolve(false),
      // Eliminados con "Eliminar chat" (la fila "Eliminados" dentro de Archivados).
      withMeta ? countHiddenChats(s.ws, viewer).catch(() => 0) : Promise.resolve(0),
      // Líneas conectadas que reciben en tandas atrasadas y no se curaron solas: aviso para volver a vincularlas.
      withMeta ? delayedNumbers(s.ws, viewer).catch(() => []) : Promise.resolve([]),
      // Cuántos bloqueó quien mira (la fila "Chats bloqueados").
      withMeta ? lockedCount('lines', s.me, s.ws).catch(() => 0) : Promise.resolve(0),
      // Líneas que no pueden sincronizar el archivado con WhatsApp: aviso para volver a vincularlas.
      withMeta ? archiveBrokenNumbers(s.ws, viewer).catch(() => []) : Promise.resolve([]),
    ]);
    // Mientras alguien mira la bandeja, la importación avanza sin esperar al cron (cada tanda reclama su fila).
    for (const im of imports) if (im.status === 'queued' || im.status === 'running') await kickImport(im.numberId);
    if (paged) {
      const page = { rows: res.rows, next: res.next ?? null, pinned: res.pinned ?? 0 };
      return conditionalJson(req, withMeta ? { ...page, imports, unreadChats, archived, hidden, dropped, delayed, archiveBroken, hubspot: hubspotOn, locked: lockedChats } : page);
    }
    return conditionalJson(req, withMeta ? { ...res, imports, unreadChats, archived, hidden, dropped, delayed, archiveBroken, hubspot: hubspotOn, locked: lockedChats } : res);
  })().finally(speed);
}

const startSchema = z
  .object({
    numberId: z.string().min(1).max(100),
    phone: z.string().min(1).max(40).optional(),
    contactId: z.string().min(1).max(100).optional(),
  })
  .refine((v) => Boolean(v.phone) !== Boolean(v.contactId));

/**
 * Chat nuevo: abre el chat 1:1 de una línea con un teléfono. { numberId, phone }
 * (con o sin "+", espacios, guiones o paréntesis) o { numberId, contactId }
 * (un contacto de GET /api/groups/contacts). Si el chat ya existe en esa línea
 * devuelve ese (200, created: false); si no, lo crea (201). No manda nada a
 * WhatsApp: el chat entra a la bandeja con su primer mensaje. Errores:
 * invalid_phone, own_number, not_connected (409), not_on_whatsapp (422),
 * chat_no_access (403).
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const parsed = startSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidInput(parsed.error);
  const line = await lineGuard(s, parsed.data.numberId);
  if (line instanceof NextResponse) return line;
  // Abrir chats consulta al proveedor: un tope propio, más bajo que el de las escrituras.
  const limited = await limitWrites('groups-new-chat', s.me, 30, 60);
  if (limited) return limited;
  try {
    const { startChat } = await import('@/lib/groups-new-chat');
    const res = await startChat(line.viewer, parsed.data);
    return NextResponse.json(res, { status: res.created ? 201 : 200 });
  } catch (err) {
    return handleGroupsError(err);
  }
}

/** Las líneas caídas con dónde está conectado su número, si está en otra línea; sin datos internos de la fila. */
async function droppedWithElsewhere(s: GroupsSession, rows: ReturnType<typeof import('@/lib/groups').droppedNumbers>) {
  const { withElsewhere } = await import('@/lib/groups-line-twins');
  const { canManageNumber, fullNumberControl } = await import('@/lib/groups-number-perms');
  const actor = s.user.actingUser ?? s.user;
  return withElsewhere(await rows, actor, (r) => canManageNumber(s.manager, r) && fullNumberControl(s.manager, r), s.ws);
}
