import { NextRequest, NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canExportCrm } from '@/lib/crm-export-access';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { requestFilter } from '@/lib/crm-filter-http';
import { getUserTimeZone } from '@/lib/user-tz';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { requestLocale } from '@/lib/request-locale';
import { exportRows, type ExportEntity } from '@/lib/crm';
import { crmError, unauthorized, forbidden } from '@/lib/crm-http';
import { resolveMatching } from '@/lib/crm-list-matching';
import { viewExportCap } from '@/lib/crm-export-cap';
import { fieldAccessFor, redactRowsFor } from '@/lib/crm-field-perms';
import { crmTranslations } from '@/lib/crm-property-labels';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { loadReadableLookups, readableCsv, readablePlan, readableTable, MAX_VIEW_COLUMNS } from '@/lib/crm-export-readable';
import { buildXlsx, XLSX_MIME } from '@/lib/xlsx-writer';
import { hasRecordViewExport, isRecordExportEntity, recordExportTable } from '@/lib/crm-export-records';
import { ownerOptions } from '@/lib/crm-owners';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENTITIES: readonly ExportEntity[] = ['contacts', 'companies', 'deals', 'activities'];

const COLUMNS: Record<ExportEntity, string[]> = {
  contacts: [
    'id', 'user_id', 'owner_id', 'owner_email', 'first_name', 'last_name', 'email', 'phone', 'job_title', 'website',
    'city', 'country', 'mobile_phone', 'street_address', 'state', 'postal_code', 'time_zone', 'linkedin_url',
    'lifecycle_stage', 'lead_status', 'source', 'company_id', 'custom',
    'created_at', 'updated_at',
  ],
  companies: [
    'id', 'user_id', 'owner_id', 'owner_email', 'name', 'domain', 'industry', 'employees', 'phone', 'website', 'city',
    'country', 'annual_revenue', 'company_type', 'street_address', 'state', 'postal_code', 'time_zone',
    'lifecycle_stage', 'custom', 'created_at', 'updated_at',
  ],
  deals: [
    'id', 'user_id', 'owner_id', 'owner_email', 'pipeline_id', 'stage_id', 'name', 'amount', 'currency', 'close_date',
    'priority', 'source', 'description', 'lost_reason', 'position', 'closed_at', 'custom',
    'created_at', 'updated_at',
  ],
  activities: [
    'id', 'user_id', 'owner_id', 'owner_email', 'type', 'subject', 'body', 'due_at', 'done', 'done_at', 'direction',
    'outcome', 'duration_min', 'contact_id', 'company_id', 'deal_id', 'created_at', 'updated_at',
  ],
};

/** Ids por consulta de exportRows (cada uno es una variable de SQLite). */
const ID_CHUNK = 5000;

/** RFC 4180: comillas dobles escapadas; quotea si tiene coma, comilla o salto. */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Admins, o un member con el permiso de exportar del CRM: sale solo lo que ve.
  if (!canExportCrm(user)) return forbidden();

  const sp = req.nextUrl.searchParams;
  const entity = sp.get('entity') as ExportEntity | null;
  const format = sp.get('format') ?? 'csv';
  // Leads, productos, quotes y objetos propios (`obj:<id>`): el export completo, en CSV o Excel para leer.
  if (entity && isRecordExportEntity(entity)) {
    if (format !== 'csv' && format !== 'xlsx') return crmError(400, 'invalid_input');
    // Sin selección ni filtros sueltos; layout solo 'readable'. `list` ("Exportar la vista") solo en leads y
    // objetos propios. Las claves van en variables: el catálogo MCP (scripts/mcp-catalog.mjs) lista los
    // params en el orden en que aparecen como literales en el archivo.
    const layoutKey = 'layout';
    const listKey = 'list';
    if (['columns', 'ids', 'filters'].some((k) => sp.has(k)) || (sp.has(layoutKey) && sp.get(layoutKey) !== 'readable')) return crmError(400, 'invalid_input');
    const listParam = sp.get(listKey);
    if (listParam !== null && (!hasRecordViewExport(entity) || listParam.length > 4000)) return crmError(400, 'invalid_input');
    const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
    const t = await crmTranslations(locale, user.id);
    const [scope, timeZone, options, owners] = await Promise.all([sessionScope(user), getUserTimeZone(), optionHelpersFor(user.id, t), ownerOptions(user)]);
    const cap = viewExportCap();
    const table = await recordExportTable(entity, {
      workspaceId: user.id,
      viewer: sessionFieldViewer(user),
      scope,
      t,
      timeZone,
      options,
      users: new Map(owners.map((o) => [o.value, o.label])),
    }, listParam !== null ? { list: new URLSearchParams(listParam), cap } : undefined);
    if (!table) return crmError(404, 'not_found');
    const isObject = String(entity).startsWith('obj:');
    await logCrmAudit(user, 'export.file', {
      entity: isObject ? 'object' : String(entity),
      count: table.rows.length,
      meta: { format, kind: listParam !== null ? 'view' : 'all', object: isObject ? table.sheet : undefined },
      headers: req.headers,
    });
    const headers: Record<string, string> = {
      'content-disposition': `attachment; filename="crm-${table.file}-${new Date().toISOString().slice(0, 10)}.${format}"`,
      // Con tope: el cliente avisa que se exportaron los primeros `cap` de `total` (y ofrece el export por mail).
      ...(table.viewTotal !== undefined
        ? { 'x-export-total': String(table.viewTotal), 'x-export-count': String(table.rows.length), 'x-export-cap': String(cap) }
        : {}),
    };
    if (format === 'xlsx') {
      return new NextResponse(Buffer.from(buildXlsx({ name: table.sheet, header: table.header, rows: table.rows, dateColumns: table.dateColumns })), {
        headers: { 'content-type': XLSX_MIME, ...headers },
      });
    }
    return new NextResponse(readableCsv(table), { headers: { 'content-type': 'text/csv; charset=utf-8', ...headers } });
  }
  if (!entity || !ENTITIES.includes(entity)) return crmError(400, 'invalid_input');
  if (format !== 'csv' && format !== 'json' && format !== 'xlsx') return crmError(400, 'invalid_input');
  // `layout`: 'raw' (ids y `custom` en JSON, el de siempre; default de CSV y JSON) o 'readable'
  // (nombres, una columna por propiedad, fechas en la zona de quien exporta; Excel siempre).
  // `columns`: las columnas de la vista (ids de la tabla, `custom:<name>`), en su orden; implica 'readable'.
  const columnsParam = sp.get('columns');
  const layout = sp.get('layout') ?? (format === 'xlsx' || columnsParam !== null ? 'readable' : 'raw');
  if (layout !== 'raw' && layout !== 'readable') return crmError(400, 'invalid_input');
  if (layout === 'raw' && (format === 'xlsx' || columnsParam !== null)) return crmError(400, 'invalid_input');
  if (layout === 'readable' && format === 'json') return crmError(400, 'invalid_input');
  let viewColumns: string[] | null = null;
  if (columnsParam !== null) {
    viewColumns = columnsParam.split(',').map((x) => x.trim()).filter(Boolean);
    if (entity === 'activities' || viewColumns.length > MAX_VIEW_COLUMNS || viewColumns.some((x) => x.length > 80)) return crmError(400, 'invalid_input');
  }

  // `filters`: el filtro avanzado del listado (contactos, empresas y deals). Uno inválido es 400, no un export completo.
  const filter =
    entity === 'activities'
      ? {}
      : await requestFilter(sp, entity, { viewer: sessionFieldViewer(user), viewerId: realUserId(user), timeZone: await getUserTimeZone() });
  if ('error' in filter) return crmError(400, 'invalid_filter');
  // `ids`: exportar solo los registros elegidos en el listado (la acción masiva). Tope como el de las otras acciones masivas.
  const idsParam = sp.get('ids');
  let ids = idsParam === null ? undefined : idsParam.split(',').map((x) => x.trim()).filter(Boolean);
  if (ids && (entity === 'activities' || ids.length === 0 || ids.length > 500 || ids.some((x) => x.length > 64))) return crmError(400, 'invalid_input');
  // `list`: "Exportar la vista": la query del listado (vista activa, filtros rápidos y avanzados, orden),
  // que se vuelve a evaluar acá con quien exporta: su alcance, sus vistas y sus permisos por campo. Con tope.
  const listQuery = sp.get('list');
  /** "Exportar la vista": cuántos registros tiene la vista (puede pasar el tope) y en qué orden van. */
  let viewTotal: number | null = null;
  // El tope de la descarga directa; más alto en el export por mail (lib/crm-export-jobs.ts).
  const cap = viewExportCap();
  if (listQuery !== null) {
    if (entity === 'activities' || ids) return crmError(400, 'invalid_input');
    const res = await resolveMatching(user, entity, listQuery, cap);
    if ('error' in res) return crmError(400, res.error);
    ids = res.ids;
    viewTotal = res.total;
  }
  const exportScope = await sessionScope(user);
  const exportFilter = filter.filters ? { model: filter.filters, customTypes: filter.customTypes, env: filter.filterEnv } : undefined;
  // Tareas de chats de Lines que quien exporta no ve: sin su texto.
  const chatReader = await sessionChatReader(user, requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')));
  // Los ids van en un IN (...): de a tandas, para no pasar el tope de variables de SQLite en una vista grande.
  let rawRows: Awaited<ReturnType<typeof exportRows>>;
  if (ids && ids.length > ID_CHUNK) {
    rawRows = [];
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      rawRows.push(...(await exportRows(user.id, entity, exportScope, exportFilter, chatReader, ids.slice(i, i + ID_CHUNK))));
    }
  } else {
    rawRows = await exportRows(user.id, entity, exportScope, exportFilter, chatReader, ids);
  }
  // Sin los campos propios ocultos para quien exporta (un member con el permiso de exportar no ve todos).
  const redacted: typeof rawRows = entity === 'activities' ? rawRows : ((await redactRowsFor(sessionFieldViewer(user), entity, rawRows as Array<{ custom: string }>)) as typeof rawRows);
  // La vista exportada sale en el orden de la vista (el de su columna de orden), no por fecha de creación.
  const order = viewTotal !== null && ids ? new Map(ids.map((id, i) => [id, i])) : null;
  const rows = order ? [...redacted].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)) : redacted;
  // Con tope: el cliente avisa que se exportaron los primeros `cap` de `total` (y ofrece el export por mail).
  const viewHeaders: Record<string, string> =
    viewTotal !== null ? { 'x-export-total': String(viewTotal), 'x-export-count': String(rows.length), 'x-export-cap': String(cap) } : {};
  const date = new Date().toISOString().slice(0, 10);
  const filename = `crm-${entity}-${date}.${format}`;
  await logCrmAudit(user, 'export.file', {
    entity,
    count: rows.length,
    meta: { format, kind: listQuery !== null ? 'view' : idsParam !== null ? 'selection' : 'all' },
    headers: req.headers,
  });

  if (layout === 'readable') {
    const viewer = sessionFieldViewer(user);
    const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
    // Solo las propiedades propias que la persona ve (las ocultas no tienen columna).
    const customFields = entity === 'activities' ? [] : (await fieldAccessFor(viewer, entity)).visible;
    const t = await crmTranslations(locale, user.id);
    // Las columnas con el texto fuera de crm.json (tableColumns.ts `ns`).
    const tStage = entity === 'deals' ? await getTranslations({ locale, namespace: 'crmStage' }) : null;
    const plan = readablePlan(entity, customFields, t, viewColumns, tStage ? { timeInStage: tStage('timeInStage') } : {});
    const scope = await sessionScope(user);
    const table = readableTable(entity, plan, rows, {
      t,
      options: await optionHelpersFor(user.id, t),
      timeZone: await getUserTimeZone(),
      lookups: await loadReadableLookups(user.id, entity, rows, customFields, scope),
    });
    const disposition = { 'content-disposition': `attachment; filename="${filename}"`, ...viewHeaders };
    if (format === 'xlsx') {
      const sheet = t.has(`settings.entities.${entity}`) ? t(`settings.entities.${entity}`) : entity;
      return new NextResponse(Buffer.from(buildXlsx({ name: sheet, header: table.header, rows: table.rows, dateColumns: table.dateColumns })), {
        headers: { 'content-type': XLSX_MIME, ...disposition },
      });
    }
    return new NextResponse(readableCsv(table), { headers: { 'content-type': 'text/csv; charset=utf-8', ...disposition } });
  }

  if (format === 'json') {
    return new NextResponse(JSON.stringify(rows, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="${filename}"`,
        ...viewHeaders,
      },
    });
  }

  const cols = COLUMNS[entity];
  const lines = [cols.join(',')];
  for (const row of rows) {
    const r = row as unknown as Record<string, unknown>;
    lines.push(cols.map((c) => csvCell(r[c])).join(','));
  }
  return new NextResponse(`${lines.join('\r\n')}\r\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      ...viewHeaders,
    },
  });
}
