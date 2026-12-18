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

const ENTITIES = ['contacts', 'companies', 'deals', 'activities', 'leads', 'tickets', 'products', 'quotes', 'meetings', 'object'] as const;

/** Objetos con nombre en singular ("el contacto Ana"): los que se borran o fusionan de a uno. */
const ONE = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;

/** Propiedades de fábrica que se editan en masa (lib/crm-bulk-fields.ts), con su nombre en `crm.audit.field`. */
export const AUDIT_FIELDS = [
  'ownerId', 'lifecycleStage', 'leadStatus', 'source', 'companyId', 'jobTitle', 'city', 'country', 'industry', 'employees',
  'stageId', 'priority', 'closeDate', 'currency', 'dealType', 'nextStep', 'wonReason',
] as const;

/** Nombre de la propiedad de una edición en masa: la de fábrica traducida, la propia con el nombre que se guardó. */
function auditProperty(t: T, r: Pick<CrmAuditEntry, 'target' | 'meta'>): string {
  const field = String(parseAuditMeta(r.meta).field ?? '');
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
  return t(`action.${r.action.replace('.', '_')}`, {
    what: auditEntityLabel(t, r),
    one: r.entity && (ONE as readonly string[]).includes(r.entity) ? t(`entityOne.${r.entity}`) : t('entityOne.record'),
    target: r.target || '',
    source: PROVIDERS[String(meta.provider ?? '')] ?? r.target ?? '',
    property: auditProperty(t, r),
    dropped: typeof meta.dropped === 'string' ? meta.dropped : '',
  });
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
