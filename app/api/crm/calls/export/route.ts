import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canExportCrm } from '@/lib/crm-export-access';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { requestLocale } from '@/lib/request-locale';
import { crmError, forbidden, unauthorized } from '@/lib/crm-http';
import { viewExportCap } from '@/lib/crm-export-cap';
import { listViewContext, sessionViewViewer } from '@/lib/crm-views';
import { isDefaultViewKey, resolveViewState, SAVED_VIEW_PARAM } from '@/lib/crm-views-shared';
import { listCallsForExport } from '@/lib/crm-calls-index';
import { parseCallFilter } from '@/lib/crm-calls-index-shared';
import { getUserTimeZone } from '@/lib/user-tz';
import { workspaceTeamId } from '@/lib/workspace';
import { listMembers } from '@/lib/teams';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLUMNS = [
  'id',
  'subject',
  'date_utc',
  'duration_min',
  'direction',
  'channel',
  'outcome',
  'contact_name',
  'contact_email',
  'company_name',
  'deal_name',
  'owner_email',
  'created_at',
] as const;

/** RFC 4180: comillas dobles escapadas; quotea si tiene coma, comilla o salto. */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Exportar llamadas en CSV (admins, o un member con el permiso de exportar del
 * CRM, como Reuniones). `list`: la query de la lista (vista activa, fechas,
 * filtros y orden), que se vuelve a evaluar acá con quien exporta; con tope, y
 * los headers dicen cuántas había. `ids`: solo las elegidas en la lista (hasta 500).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!canExportCrm(user)) return forbidden();
  // 10.000 en la descarga directa; más alto solo en el export por mail (lib/crm-export-jobs.ts).
  const cap = viewExportCap();

  const sp = req.nextUrl.searchParams;
  const idsParam = sp.get('ids');
  const ids = idsParam === null ? undefined : idsParam.split(',').map((x) => x.trim()).filter(Boolean);
  if (ids && (ids.length === 0 || ids.length > 500 || ids.some((x) => x.length > 64))) return crmError(400, 'invalid_input');

  // El estado de la lista como lo arma la página: la vista activa y los params.
  const list = new URLSearchParams(sp.get('list') ?? '');
  const params: Record<string, string> = Object.fromEntries(list.entries());
  if (!params[SAVED_VIEW_PARAM] && params.range && isDefaultViewKey('calls', params.range)) params[SAVED_VIEW_PARAM] = params.range;
  const viewer = await sessionViewViewer(user);
  const views = await listViewContext(viewer, 'calls', params[SAVED_VIEW_PARAM], new Set());
  const { state } = resolveViewState('calls', params, views.activeQuery);
  const filter = parseCallFilter(state);

  const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
  const [scope, timeZone, chatReader] = await Promise.all([sessionScope(user), getUserTimeZone(), sessionChatReader(user, locale)]);
  const ctx = { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone };
  const teamId = workspaceTeamId(user);
  const [{ rows, total }, members] = await Promise.all([
    listCallsForExport(filter, ctx, cap, ids),
    teamId ? listMembers(teamId) : Promise.resolve([{ user_id: user.id, email: user.email }]),
  ]);
  const emails = new Map(members.map((m) => [m.user_id, m.email]));

  const lines = [COLUMNS.join(',')];
  for (const r of rows) {
    const channel = r.channel ?? '';
    const cells: Record<(typeof COLUMNS)[number], unknown> = {
      id: r.id,
      subject: r.subject,
      date_utc: r.starts_at,
      duration_min: r.duration_min,
      direction: r.direction,
      channel: channel === '' || channel === 'browser' ? 'phone' : channel,
      outcome: r.outcome,
      contact_name: r.contact_name,
      contact_email: r.contact_email,
      company_name: r.company_name,
      deal_name: r.deal_name,
      owner_email: r.owner_id ? emails.get(r.owner_id) ?? '' : '',
      created_at: r.created_at,
    };
    lines.push(COLUMNS.map((c) => csvCell(cells[c])).join(','));
  }
  const date = new Date().toISOString().slice(0, 10);
  await logCrmAudit(user, 'export.file', { entity: 'calls', count: rows.length, meta: { format: 'csv', kind: ids ? 'selection' : 'view' }, headers: req.headers });
  return new NextResponse(`${lines.join('\r\n')}\r\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="crm-calls-${date}.csv"`,
      'x-export-total': String(total),
      'x-export-count': String(rows.length),
      'x-export-cap': String(cap),
    },
  });
}
