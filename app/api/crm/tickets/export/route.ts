import { NextRequest, NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canExportCrm } from '@/lib/crm-export-access';
import { sessionScope } from '@/lib/crm-visibility';
import { requestLocale } from '@/lib/request-locale';
import { crmError, forbidden, unauthorized } from '@/lib/crm-http';
import { viewExportCap } from '@/lib/crm-export-cap';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import { listViewContext, sessionViewViewer } from '@/lib/crm-views';
import { resolveViewState, SAVED_VIEW_PARAM } from '@/lib/crm-views-shared';
import { listTicketsForExport, ticketFilterFromState } from '@/lib/crm-tickets';
import { listFilterFor } from '@/lib/crm-filter-http';
import { ownerOptions } from '@/lib/crm-owners';
import { parseCustom } from '@/lib/crm';
import { localDateTime, readableCsv } from '@/lib/crm-export-readable';
// Del lib y no de components/crm/customFieldViews: esta ruta entra al catálogo MCP (y de ahí al asistente),
// y ese archivo arrastra componentes cliente del CRM a rutas que no reciben sus mensajes.
import { formatCustomFieldValue } from '@/lib/crm-custom-fields';
import { buildXlsx, XLSX_MIME, type XlsxCell } from '@/lib/xlsx-writer';
import { getUserTimeZone } from '@/lib/user-tz';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Columnas del export, en el orden de siempre; las de la tabla (`columns`) eligen y ordenan. */
const BUILTIN = ['id', 'name', 'description', 'pipeline', 'stage', 'status', 'priority', 'source', 'owner', 'contact', 'contactEmail', 'company', 'deal', 'created', 'closed', 'lastActivity'] as const;
type Builtin = (typeof BUILTIN)[number];
/** Columna de la tabla → columnas del archivo (el contacto de la tabla sale como contacto, su email y la empresa). */
const FROM_TABLE: Record<string, Builtin[]> = {
  name: ['id', 'name', 'description'],
  pipeline: ['pipeline'],
  stage: ['stage', 'status'],
  priority: ['priority'],
  contact: ['contact', 'contactEmail'],
  company: ['company'],
  deal: ['deal'],
  source: ['source'],
  owner: ['owner'],
  lastActivity: ['lastActivity'],
  created: ['created'],
  closed: ['closed'],
};
const DATES = new Set<Builtin>(['created', 'closed', 'lastActivity']);

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!canExportCrm(user)) return forbidden();
  // 10.000 en la descarga directa; más alto solo en el export por mail (lib/crm-export-jobs.ts).
  const cap = viewExportCap();
  const sp = req.nextUrl.searchParams;
  const format = sp.get('format') ?? 'csv';
  if (format !== 'csv' && format !== 'xlsx') return crmError(400, 'invalid_input');
  const idsParam = sp.get('ids');
  const ids = idsParam === null ? undefined : idsParam.split(',').map((x) => x.trim()).filter(Boolean);
  if (ids && (ids.length === 0 || ids.length > 500 || ids.some((x) => x.length > 64))) return crmError(400, 'invalid_input');
  const columnsParam = sp.get('columns');
  const tableCols = columnsParam === null ? null : columnsParam.split(',').map((x) => x.trim()).filter(Boolean);
  if (tableCols && (tableCols.length > 120 || tableCols.some((x) => x.length > 120))) return crmError(400, 'invalid_input');

  const viewer = sessionFieldViewer(user);
  const access = await fieldAccessFor(viewer, 'tickets');
  // El estado de la lista como lo arma la página: la vista activa y los params ("Exportar la vista").
  const params: Record<string, string> = Object.fromEntries(new URLSearchParams(sp.get('list') ?? '').entries());
  const views = await listViewContext(await sessionViewViewer(user), 'tickets', params[SAVED_VIEW_PARAM], access.hidden);
  const { state } = resolveViewState('tickets', params, views.activeQuery);
  const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
  const [scope, timeZone, owners, t] = await Promise.all([sessionScope(user), getUserTimeZone(), ownerOptions(user), getTranslations({ locale, namespace: 'crm' })]);
  const filter = ticketFilterFromState(state, realUserId(user));
  // El filtro avanzado de la vista, leído igual que en la página (lo que no se aplica ahí, acá tampoco).
  const advanced = await listFilterFor(viewer, 'tickets', state.filters, { viewerId: realUserId(user), timeZone });
  const { rows, total } = await listTicketsForExport(user.id, { ...filter, ...advanced, ownerScope: scope }, cap, ids);

  // Columnas: las de la tabla en su orden (más el id y la descripción con el nombre), o todas.
  const visibleCustom = access.visible;
  const customIds = new Set(visibleCustom.map((f) => `custom:${f.name}`));
  const plan: string[] = [];
  if (tableCols) {
    for (const c of tableCols) {
      for (const b of FROM_TABLE[c] ?? (customIds.has(c) ? [c] : [])) if (!plan.includes(b)) plan.push(b);
    }
    if (!plan.includes('name')) plan.unshift('id', 'name');
  } else {
    plan.push(...BUILTIN, ...visibleCustom.map((f) => `custom:${f.name}`));
  }
  const label = (c: string): string => {
    if (c.startsWith('custom:')) return visibleCustom.find((f) => `custom:${f.name}` === c)?.label ?? c;
    return t(`tickets.export.${c as Builtin}`);
  };
  const ownerName = new Map(owners.map((o) => [o.value, o.label]));
  const priv = t('common.privateRecord');
  const cellCtx = { locale, yes: t('common.yes'), no: t('common.no'), users: ownerName, timeZone };
  const body: XlsxCell[][] = rows.map((r) => {
    const custom = parseCustom(redactCustomJson(r.custom, access.hidden));
    const value = (c: string): XlsxCell => {
      if (c.startsWith('custom:')) {
        const cf = visibleCustom.find((f) => `custom:${f.name}` === c);
        return cf ? formatCustomFieldValue(cf, custom[cf.name], cellCtx) : '';
      }
      switch (c as Builtin) {
        case 'id':
          return r.id;
        case 'name':
          return r.name;
        case 'description':
          return r.description;
        case 'pipeline':
          return r.pipeline_name ?? '';
        case 'stage':
          return r.stage_name ?? '';
        case 'status':
          return r.stage_kind ? t(`tickets.status.${r.stage_kind}`) : '';
        case 'priority':
          return r.priority ? t(`tickets.priority.${r.priority}` as 'tickets.priority.low') : '';
        case 'source':
          return r.source ? t(`tickets.source.${r.source}` as 'tickets.source.email') : '';
        case 'owner':
          return ownerName.get(r.owner_id ?? user.id) ?? r.owner_name ?? '';
        case 'contact':
          return r.contact_private ? priv : r.contact_name ?? '';
        case 'contactEmail':
          return r.contact_private ? '' : r.contact_email ?? '';
        case 'company':
          return r.company_private ? priv : r.company_name ?? '';
        case 'deal':
          return r.deal_private ? priv : r.deal_name ?? '';
        case 'created':
          return localDateTime(r.created_at, timeZone);
        case 'closed':
          return localDateTime(r.closed_at, timeZone);
        case 'lastActivity':
          return localDateTime(r.last_activity_at, timeZone);
      }
      return '';
    };
    return plan.map(value);
  });
  const table = {
    header: plan.map(label),
    rows: body,
    dateColumns: plan.flatMap((c, i) => (DATES.has(c as Builtin) ? [i] : [])),
  };
  const date = new Date().toISOString().slice(0, 10);
  const headers = {
    'content-disposition': `attachment; filename="crm-tickets-${date}.${format}"`,
    'x-export-total': String(total),
    'x-export-count': String(rows.length),
    'x-export-cap': String(cap),
  };
  await logCrmAudit(user, 'export.file', { entity: 'tickets', count: rows.length, meta: { format, kind: ids ? 'selection' : sp.has('list') ? 'view' : 'all' }, headers: req.headers });
  if (format === 'xlsx') {
    return new NextResponse(Buffer.from(buildXlsx({ name: t('tickets.title'), ...table })), { headers: { 'content-type': XLSX_MIME, ...headers } });
  }
  return new NextResponse(readableCsv(table), { headers: { 'content-type': 'text/csv; charset=utf-8', ...headers } });
}
