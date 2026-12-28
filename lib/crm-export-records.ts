/**
 * CRM — export de leads, productos, quotes y registros de objetos propios, en
 * CSV o Excel para leer (como el de tickets): un encabezado por propiedad,
 * nombres en lugar de ids, opciones con su nombre, una columna por propiedad
 * propia que la persona ve y fechas en su zona horaria. Server-only.
 *
 * Lo que sale es lo que la persona ve: leads y registros dentro de su alcance
 * por owner, quotes de deals que ve, asociados que no ve como "Registro
 * privado" y sin los campos ocultos por permisos por campo. Los productos son
 * del workspace (el catálogo es uno solo).
 *
 * La ruta es /api/crm/export con `entity=leads|products|quotes|obj:<id>`. En leads y objetos propios,
 * `list` (la query del listado) exporta la vista: los mismos filtros, búsqueda y orden que la tabla,
 * hasta EXPORT_VIEW_CAP filas, con el total para avisar si la vista tiene más.
 */
import { parseCustom } from './crm';
import { fieldAccessFor, redactCustomJson, type FieldViewer } from './crm-field-perms';
import type { OwnerScope } from './crm-visibility';
import type { CrmT, OptionHelpers } from './crm-property-options';
import { listLeadsForExport, listLeadsView, type LeadFilter } from './crm-leads';
import { listProductsForExport, listQuotesForExport, parseQuoteItems } from './crm-products';
import { getObject, listRecordsForExport, listRecordsView, objectEntity, type RecordFilter } from './crm-objects';
import { parseFilterRules } from './crm-filters';
import { listFilterFor } from './crm-filter-http';
import { listViewContext, viewViewerFor } from './crm-views';
import { SAVED_VIEW_PARAM, resolveViewState } from './crm-views-shared';
import { filterTypeFor } from './crm-custom-fields';
import { customValue, localDateTime, type ReadableTable } from './crm-export-readable';
import type { XlsxCell } from './xlsx-writer';

export const RECORD_EXPORT_ENTITIES = ['leads', 'products', 'quotes'] as const;
export type RecordExportEntity = (typeof RECORD_EXPORT_ENTITIES)[number] | `obj:${string}`;

/** `leads`, `products`, `quotes` u `obj:<id>` (un objeto propio). */
export function isRecordExportEntity(entity: string): entity is RecordExportEntity {
  return (RECORD_EXPORT_ENTITIES as readonly string[]).includes(entity) || /^obj:[\w-]{1,64}$/.test(entity);
}

export interface RecordExportContext {
  workspaceId: string;
  viewer: FieldViewer;
  scope: OwnerScope | undefined;
  t: CrmT;
  timeZone: string;
  options: OptionHelpers;
  /** id → nombre de las personas del workspace (owners y campos de tipo persona). */
  users: ReadonlyMap<string, string>;
}

export interface RecordExport extends ReadableTable {
  /** Nombre de la hoja de Excel y del archivo (`crm-<file>-<fecha>`). */
  sheet: string;
  file: string;
  /** "Exportar la vista": cuántos registros tiene la vista (puede pasar el tope). */
  viewTotal?: number;
}

/** Entidades con "Exportar la vista" desde su listado: leads y objetos propios. */
export function hasRecordViewExport(entity: RecordExportEntity): boolean {
  return entity === 'leads' || entity.startsWith('obj:');
}

/** La query del listado ("Exportar la vista") y el tope de filas. */
export interface RecordViewQuery {
  list: URLSearchParams;
  cap: number;
}

const LEAD_STATUSES = ['open', 'qualified', 'disqualified'] as const;
const LEAD_SORTS = ['newest', 'oldest', 'name', 'last_activity'] as const;
const RECORD_SORTS = ['newest', 'oldest', 'name', 'name_desc'] as const;

function pick<T extends string>(v: string | null, allowed: readonly T[]): T | undefined {
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

/**
 * Los filtros del listado de leads (app/[locale]/app/crm/leads/(list)/page.tsx) desde su query. En el
 * board no cuentan la etapa ni el estado, como en la página.
 */
export function leadViewFilter(list: URLSearchParams, viewerId?: string): Omit<LeadFilter, 'ownerScope' | 'page' | 'pageSize' | 'contactId' | 'companyId'> {
  const board = list.get('view') === 'board';
  // `me` (la vista "Mis leads abiertos" o una guardada así): quien mira.
  const owner = list.get('owner') === 'me' ? viewerId : list.get('owner');
  return {
    q: list.get('q')?.trim() || undefined,
    owner: owner || undefined,
    listId: list.get('list') || undefined,
    stageId: board ? undefined : list.get('stage') || undefined,
    status: board ? undefined : pick(list.get('status'), LEAD_STATUSES),
    sort: board ? 'newest' : pick(list.get('sort'), LEAD_SORTS) ?? 'newest',
  };
}

const enumLabel = (t: CrmT, prop: string, v: string) => (t.has(`enums.${prop}.${v}`) ? t(`enums.${prop}.${v}`) : v);

type Col<R> = { label: string; value: (r: R) => XlsxCell; date?: boolean };

function build<R>(rows: R[], cols: Array<Col<R>>, sheet: string, file: string): RecordExport {
  return {
    sheet,
    file,
    header: cols.map((c) => c.label),
    rows: rows.map((r) => cols.map((c) => c.value(r))),
    dateColumns: cols.flatMap((c, i) => (c.date ? [i] : [])),
  };
}

/** Una columna por campo propio visible, con el valor como se lee en la ficha. */
async function customCols<R extends { custom: string }>(ctx: RecordExportContext, entity: string): Promise<Array<Col<R>>> {
  const access = await fieldAccessFor(ctx.viewer, entity);
  const cellCtx = { t: ctx.t, timeZone: ctx.timeZone, lookups: { people: ctx.users } };
  const parsed = new WeakMap<object, Record<string, unknown>>();
  const customOf = (r: R) => {
    let c = parsed.get(r);
    if (!c) parsed.set(r, (c = parseCustom(redactCustomJson(r.custom, access.hidden))));
    return c;
  };
  return access.visible.map((f) => ({
    label: f.label,
    value: (r: R) => customValue(f, customOf(r)[f.name], cellCtx),
    date: f.type === 'date' || f.type === 'datetime',
  }));
}

/**
 * La tabla del export, o null si el objeto propio no existe en el workspace.
 * Sin tope de filas, como el export completo de contactos, empresas y deals.
 */
export async function recordExportTable(entity: RecordExportEntity, ctx: RecordExportContext, view?: RecordViewQuery): Promise<RecordExport | null> {
  const { t, timeZone, users } = ctx;
  const when = (v: string | null | undefined) => localDateTime(v, timeZone);
  const person = (id: string | null | undefined, fallback?: string | null) => (id ? users.get(id) ?? fallback ?? '' : '');
  const priv = t('common.privateRecord');

  if (entity === 'leads') {
    let viewTotal: number | undefined;
    let rows: Awaited<ReturnType<typeof listLeadsForExport>>;
    if (view) {
      // El estado del listado como lo arma la página: la vista guardada activa (`sv`) y los params de la URL.
      const params = Object.fromEntries(view.list.entries());
      const access = await fieldAccessFor(ctx.viewer, 'leads');
      const views = await listViewContext(await viewViewerFor(ctx.viewer), 'leads', params[SAVED_VIEW_PARAM], access.hidden);
      const { state } = resolveViewState('leads', params, views.activeQuery);
      const list = new URLSearchParams(state);
      if (view.list.get('view') === 'board') list.set('view', 'board');
      const advanced = await listFilterFor(ctx.viewer, 'leads', state.filters, { viewerId: ctx.viewer.personId, timeZone: ctx.timeZone });
      const res = await listLeadsView(ctx.workspaceId, { ...leadViewFilter(list, ctx.viewer.personId), ...advanced, ownerScope: ctx.scope }, view.cap);
      rows = res.rows;
      viewTotal = res.total;
    } else {
      rows = await listLeadsForExport(ctx.workspaceId, ctx.scope);
    }
    type R = (typeof rows)[number];
    const L = (k: string) => t(`leads.export.${k}`);
    const cols: Array<Col<R>> = [
      { label: L('id'), value: (r) => r.id },
      { label: L('name'), value: (r) => r.name },
      { label: L('stage'), value: (r) => r.stage_name ?? '' },
      { label: L('status'), value: (r) => (r.stage_kind ? t(`leads.stageKinds.${r.stage_kind}`) : '') },
      { label: L('source'), value: (r) => (r.source ? ctx.options.label('source', r.source) : '') },
      { label: L('owner'), value: (r) => person(r.owner_id, r.owner_name) },
      { label: L('contact'), value: (r) => (r.contact_private ? priv : r.contact_name ?? '') },
      { label: L('contactEmail'), value: (r) => (r.contact_private ? '' : r.contact_email ?? '') },
      { label: L('company'), value: (r) => (r.company_private ? priv : r.company_name ?? '') },
      { label: L('deal'), value: (r) => (r.deal_private ? priv : r.deal_name ?? '') },
      { label: L('disqualifyReason'), value: (r) => r.disqualify_reason },
      { label: L('converted'), value: (r) => when(r.converted_at), date: true },
      { label: L('lastActivity'), value: (r) => when(r.last_activity_at), date: true },
      { label: L('created'), value: (r) => when(r.created_at), date: true },
      { label: L('updated'), value: (r) => when(r.updated_at), date: true },
      ...(await customCols<R>(ctx, 'leads')),
    ];
    return { ...build(rows, cols, t('settings.entities.leads'), 'leads'), viewTotal };
  }

  if (entity === 'products') {
    const rows = await listProductsForExport(ctx.workspaceId);
    type R = (typeof rows)[number];
    const L = (k: string) => t(`products.export.${k}`);
    const cols: Array<Col<R>> = [
      { label: L('id'), value: (r) => r.id },
      { label: L('name'), value: (r) => r.name },
      { label: L('sku'), value: (r) => r.sku },
      { label: L('folder'), value: (r) => r.folder_name ?? '' },
      { label: L('description'), value: (r) => r.description },
      { label: L('price'), value: (r) => r.price },
      { label: L('currency'), value: (r) => r.currency },
      // "EUR 90; BRL 500": el precio cargado para cada moneda extra.
      { label: L('otherPrices'), value: (r) => Object.entries(r.prices ?? {}).map(([c, v]) => `${c} ${v}`).join('; ') },
      { label: L('recurring'), value: (r) => enumLabel(t, 'recurring', r.recurring) },
      { label: L('tax'), value: (r) => r.tax_pct },
      { label: L('status'), value: (r) => (r.active ? t('products.active') : t('products.archived')) },
      { label: L('created'), value: (r) => when(r.created_at), date: true },
      { label: L('updated'), value: (r) => when(r.updated_at), date: true },
    ];
    return build(rows, cols, t('settings.entities.products'), 'products');
  }

  if (entity === 'quotes') {
    const rows = await listQuotesForExport(ctx.workspaceId, ctx.scope);
    type R = (typeof rows)[number];
    const L = (k: string) => t(`quotes.export.${k}`);
    const cols: Array<Col<R>> = [
      { label: L('id'), value: (r) => r.id },
      { label: L('number'), value: (r) => r.number },
      { label: L('title'), value: (r) => r.title },
      { label: L('deal'), value: (r) => r.deal_name ?? '' },
      { label: L('status'), value: (r) => enumLabel(t, 'quoteStatus', r.status) },
      { label: L('currency'), value: (r) => r.currency },
      { label: L('subtotal'), value: (r) => r.subtotal },
      { label: L('discount'), value: (r) => r.discount_total },
      { label: L('tax'), value: (r) => r.tax_total },
      { label: L('total'), value: (r) => r.total },
      // Las líneas en una celda: "2 × Plan Pro; 1 × Setup".
      { label: L('items'), value: (r) => parseQuoteItems(r.items).map((i) => `${i.quantity} × ${i.name}`).join('; ') },
      { label: L('recipientName'), value: (r) => r.recipient_name },
      { label: L('recipientEmail'), value: (r) => r.recipient_email },
      { label: L('recipientCompany'), value: (r) => r.recipient_company },
      { label: L('createdBy'), value: (r) => person(r.created_by) },
      { label: L('expires'), value: (r) => when(r.expires_at), date: true },
      { label: L('sent'), value: (r) => when(r.sent_at), date: true },
      { label: L('accepted'), value: (r) => when(r.accepted_at), date: true },
      { label: L('declined'), value: (r) => when(r.declined_at), date: true },
      { label: L('declineReason'), value: (r) => r.decline_reason },
      { label: L('created'), value: (r) => when(r.created_at), date: true },
    ];
    return build(rows, cols, t('settings.entities.quotes'), 'quotes');
  }

  const object = await getObject(ctx.workspaceId, entity.slice(4));
  if (!object) return null;
  let viewTotal: number | undefined;
  let rows: Awaited<ReturnType<typeof listRecordsForExport>>;
  if (view) {
    // El filtro avanzado solo sobre propiedades que la persona ve (las demás se descartan, como en la página).
    const visible = (await fieldAccessFor(ctx.viewer, objectEntity(object.id))).visible;
    const customTypes = Object.fromEntries(visible.map((d) => [d.name, filterTypeFor(d.type)]));
    const filters = parseFilterRules(view.list.get('filters') ?? undefined).filter((r) => !r.f.startsWith('custom:') || r.f.slice(7) in customTypes);
    const f: Omit<RecordFilter, 'page' | 'pageSize'> = {
      q: view.list.get('q')?.trim() || undefined,
      owner: view.list.get('owner') || undefined,
      filters,
      customTypes,
      ownerScope: ctx.scope,
      sort: pick(view.list.get('sort'), RECORD_SORTS) ?? 'newest',
    };
    const res = await listRecordsView(ctx.workspaceId, object.id, f, view.cap);
    rows = res.rows;
    viewTotal = res.total;
  } else {
    rows = await listRecordsForExport(ctx.workspaceId, object.id, ctx.scope);
  }
  type R = (typeof rows)[number];
  const L = (k: string) => t(`objects.export.${k}`);
  const cols: Array<Col<R>> = [
    { label: L('id'), value: (r) => r.id },
    { label: object.primary_label || t('objects.defaultPrimary'), value: (r) => r.name },
    { label: L('owner'), value: (r) => person(r.owner_id) },
    { label: L('created'), value: (r) => when(r.created_at), date: true },
    { label: L('updated'), value: (r) => when(r.updated_at), date: true },
    ...(await customCols<R>(ctx, objectEntity(object.id))),
  ];
  return { ...build(rows, cols, object.plural, object.slug), viewTotal };
}
