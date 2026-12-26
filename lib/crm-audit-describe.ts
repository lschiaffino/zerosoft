/**
 * Texto de cada evento del registro de auditoría del CRM (lib/crm-audit.ts),
 * con las traducciones de `crm.audit`. Lo usan la página y el CSV.
 */
import { auditCategory, parseAuditMeta, type CrmAuditEntry } from './crm-audit';

type T = (key: string, values?: Record<string, string | number>) => string;

/** Nombres de los CRMs de origen de un import por API (marcas: no se traducen). */
const PROVIDERS: Record<string, string> = { hubspot: 'HubSpot', pipedrive: 'Pipedrive' };

/** Ajustes generales (crmSettingsSchema) que el detalle nombra. */
export const SETTING_KEYS = ['baseCurrency', 'quoteAcceptMovesDeal', 'callOutcomes', 'whatsappOutcomes', 'lifecycleAuto', 'autoCreateCompany'] as const;

const ENTITIES = ['contacts', 'companies', 'deals', 'activities', 'leads', 'tickets', 'products', 'quotes', 'meetings', 'calls', 'object'] as const;

/** Objetos con nombre en singular ("el contacto Ana"): los que se borran o fusionan de a uno. */
const ONE = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;

/** Propiedades de fábrica que se editan en masa (lib/crm-bulk-fields.ts), con su nombre en `crm.audit.field`. */
export const AUDIT_FIELDS = [
  'ownerId', 'lifecycleStage', 'leadStatus', 'source', 'companyId', 'jobTitle', 'city', 'country', 'industry', 'employees',
  'stageId', 'priority', 'closeDate', 'currency', 'dealType', 'nextStep', 'wonReason',
] as const;

/**
 * Más propiedades de fábrica que nombra una edición de un registro (además de las de la edición en
 * masa), con su nombre en `crm.audit.field`. Las que no están acá salen con la clave en palabras.
 */
export const EDIT_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'mobilePhone', 'website', 'streetAddress', 'state', 'postalCode', 'timeZone', 'linkedinUrl',
  'name', 'domain', 'description', 'annualRevenue', 'companyType', 'foundedYear', 'parentCompanyId',
  'amount', 'lostReason', 'amountOverride', 'pipelineId', 'contactId', 'dealId', 'disqualifyReason',
] as const;

/** Hasta cuántas propiedades nombra una edición; las demás van como "y N más". */
const MAX_NAMED = 3;

/** "annualRevenue" → "annual revenue": para una propiedad de fábrica sin nombre traducido. */
function words(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

/** Nombre de una propiedad de una edición de un registro o de un workflow. */
function editedPropertyName(t: T, key: string, labels: Record<string, string>): string {
  if (key.startsWith('custom:')) return labels[key.slice(7)] || key.slice(7);
  if ((AUDIT_FIELDS as readonly string[]).includes(key) || (EDIT_FIELDS as readonly string[]).includes(key)) return t(`field.${key}`);
  return words(key);
}

function parseLabels(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Nombre de la propiedad de una edición en masa: la de fábrica traducida, la propia con el nombre que se guardó. */
function auditProperty(t: T, r: Pick<CrmAuditEntry, 'target' | 'meta'>): string {
  const meta = parseAuditMeta(r.meta);
  if (typeof meta.fields === 'string' && meta.fields) {
    const labels = parseLabels(meta.labels);
    const keys = meta.fields.split(',').filter(Boolean);
    const named = keys.slice(0, MAX_NAMED).map((k) => editedPropertyName(t, k, labels)).join(', ');
    return keys.length > MAX_NAMED ? t('andMore', { names: named, count: keys.length - MAX_NAMED }) : named;
  }
  const field = String(meta.field ?? '');
  return (AUDIT_FIELDS as readonly string[]).includes(field) ? t(`field.${field}`) : r.target || field;
}

/** Nombre del objeto ("contactos", "deals"…); en objetos propios, su nombre. */
export function auditEntityLabel(t: T, r: Pick<CrmAuditEntry, 'entity' | 'target' | 'meta'>): string {
  const meta = parseAuditMeta(r.meta);
  if (typeof meta.object === 'string' && meta.object) return meta.object;
  return r.entity && (ENTITIES as readonly string[]).includes(r.entity) ? t(`entity.${r.entity}`) : t('entity.records');
}

export function auditCategoryLabel(t: T, r: Pick<CrmAuditEntry, 'action'>): string {
  const c = auditCategory(r.action);
  return c ? t(`category.${c}`) : r.action;
}

/** Una línea legible: "Exportó contactos", "Borró el pipeline Ventas"… La cantidad va en su columna. */
export function describeAudit(t: T, r: CrmAuditEntry): string {
  const meta = parseAuditMeta(r.meta);
  // Un workflow que cambió un solo registro lo nombra en la línea, como una edición desde la ficha.
  const record = r.action === 'records.workflow_edited' && typeof meta.record === 'string' && meta.record ? meta.record : '';
  return t(`action.${r.action.replace('.', '_')}${record ? '_one' : ''}`, {
    record,
    what: auditEntityLabel(t, r),
    one: r.entity && (ONE as readonly string[]).includes(r.entity) ? t(`entityOne.${r.entity}`) : t('entityOne.record'),
    target: r.target || '',
    source: PROVIDERS[String(meta.provider ?? '')] ?? r.target ?? '',
    property: auditProperty(t, r),
    dropped: typeof meta.dropped === 'string' ? meta.dropped : '',
  });
}

const RECORD_PATH: Record<string, string> = { contacts: 'contacts', companies: 'companies', deals: 'deals', leads: 'leads', tickets: 'tickets' };

/** Link a la ficha del registro de una edición (o de un cambio de workflow en un solo registro); null si no hay uno. */
export function auditRecordHref(r: Pick<CrmAuditEntry, 'action' | 'entity' | 'meta'>): string | null {
  if (r.action !== 'records.edited' && r.action !== 'records.workflow_edited') return null;
  const id = parseAuditMeta(r.meta).recordId;
  const path = r.entity ? RECORD_PATH[r.entity] : undefined;
  return typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && path ? `/app/crm/${path}/${id}` : null;
}

/** Datos extra del evento (formato, tipo de export, archivo…), ya traducidos. */
export function auditDetails(t: T, r: CrmAuditEntry): string[] {
  const meta = parseAuditMeta(r.meta);
  const out: string[] = [];
  if (typeof meta.kind === 'string' && ['all', 'view', 'selection'].includes(meta.kind)) out.push(t(`kind.${meta.kind}`));
  if (typeof meta.format === 'string' && meta.format) out.push(meta.format.toUpperCase());
  if (typeof meta.file === 'string' && meta.file) out.push(meta.file);
  if (typeof meta.mode === 'string' && ['skip', 'update'].includes(meta.mode)) out.push(t(`mode.${meta.mode}`));
  if (r.action === 'delete.purged' && meta.all === true) out.push(t('purgedAll'));
  if (typeof meta.visibility === 'string' && ['all', 'mine', 'team'].includes(meta.visibility)) out.push(t(`visibility.${meta.visibility}`));
  if (typeof meta.keys === 'string' && meta.keys) {
    for (const k of meta.keys.split(',')) if ((SETTING_KEYS as readonly string[]).includes(k)) out.push(t(`setting.${k}`));
  }
  if (typeof meta.rules === 'number') out.push(t('rules', { count: meta.rules }));
  if (typeof meta.batch === 'string' && ['create', 'update', 'upsert', 'delete'].includes(meta.batch)) out.push(t(`batch.${meta.batch}`));
  if (meta.source === 'api') out.push(t('source.api'));
  if (r.action === 'import.file') out.push(t('importCounts', { created: Number(meta.created ?? 0), updated: Number(meta.updated ?? 0) }));
  return out;
}
