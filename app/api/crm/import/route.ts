import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { sessionScope } from '@/lib/crm-visibility';
import {
  importCompanies,
  importContacts,
  importDeals,
  importTickets,
  normalizeImportValue,
  type MappedCompanyRow,
  type MappedContactRow,
  type MappedDealRow,
  type MappedTicketRow,
} from '@/lib/crm-import';
import { importActivities, type MappedActivityRow } from '@/lib/crm-import-activities';
import { crmError, unauthorized, limitAction } from '@/lib/crm-http';
import {
  importActivityRowSchema,
  importCompanyRowSchema,
  importContactRowSchema,
  importDealRowSchema,
  importTicketRowSchema,
} from '@/lib/crm-schema';
import { logCrmAudit } from '@/lib/crm-audit';
import { isUniqueEntity, uniqueFieldDef } from '@/lib/crm-unique';
import { labelMultiError, splitMultiRows, type MultiObject } from '@/lib/crm-import-multi';
import type { ImportResult } from '@/lib/crm-import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Las filas ya vienen mapeadas (header → campo) como objetos string→string.
// Cada fila se sanea campo por campo con el schema de import: lo que no valida
// se descarta (un "Lead" en mayúscula se acepta como 'lead'), así una celda
// mala no tumba el import entero. El email se pasa tal cual para que la lib
// lo reporte como error de esa fila. Los valores de HubSpot ("Marketing
// Qualified Lead", "In Progress"…) se traducen antes de validar, y las claves
// `custom.<name>` pasan como texto: la lib las convierte según el tipo.
const importSchema = z.object({
  /** `multi`: varios objetos en un archivo (columnas `contact.*`, `company.*`, `deal.*` y `ticket.*`; lib/crm-import-multi.ts). */
  entity: z.enum(['contacts', 'companies', 'deals', 'tickets', 'activities', 'multi']),
  mode: z.enum(['skip', 'update']),
  /**
   * Propiedad de valor único que encuentra el registro a actualizar (como el
   * "unique identifier" del import de HubSpot): contactos, empresas y deals.
   */
  matchField: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64).optional(),
  rows: z.array(z.record(z.string(), z.string())).min(1).max(5000),
  /**
   * El archivo tal cual (para el historial y su archivo de errores): nombre,
   * encabezados y las celdas de cada fila, alineadas con `rows`.
   */
  source: z
    .object({
      fileName: z.string().max(255).optional(),
      headers: z.array(z.string().max(2000)).max(500),
      rows: z.array(z.array(z.string().max(20000)).max(500)).max(5000),
    })
    .optional(),
});

type RowSchema =
  | typeof importContactRowSchema
  | typeof importCompanyRowSchema
  | typeof importDealRowSchema
  | typeof importTicketRowSchema
  | typeof importActivityRowSchema;

const CUSTOM_KEY = /^custom\.([A-Za-z0-9_-]{1,64})$/;

function sanitizeRows(rows: Array<Record<string, string>>, schema: RowSchema): Array<Record<string, unknown>> {
  const shape = schema.shape as Record<string, z.ZodTypeAny>;
  return rows.map((raw) => {
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(shape)) {
      const value = raw[key]?.trim();
      if (!value) continue;
      if (key === 'email') {
        out.email = value;
        continue;
      }
      if (key === 'employees') {
        const n = Number(value.replace(/[^\d]/g, ''));
        if (value.replace(/[^\d]/g, '') && Number.isSafeInteger(n)) out.employees = n;
        continue;
      }
      // El origen se busca después entre las opciones del workspace (por nombre primero; el mapeo de otros
      // CRMs, solo si no hay una propia con ese nombre): acá no se pisa.
      const normalized = key === 'source' ? value : normalizeImportValue(key, value);
      for (const candidate of [normalized, normalized.toLowerCase()]) {
        const r = field.safeParse(candidate);
        if (r.success && r.data !== undefined) {
          out[key] = r.data;
          break;
        }
      }
    }
    const custom: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      const m = CUSTOM_KEY.exec(key);
      const v = value?.trim();
      if (m && v) custom[m[1]] = v.slice(0, 500);
    }
    if (Object.keys(custom).length) out.custom = custom;
    return out;
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await limitAction(realUserId(user), 'import', 20, 3600);
  if (limited) return limited;

  const body: unknown = await req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) return crmError(400, 'invalid_input');

  const { entity, mode, rows, matchField, source: rawSource } = parsed.data;
  // Las celdas originales valen solo si vienen alineadas con las filas.
  const source = {
    actorId: realUserId(user),
    fileName: rawSource?.fileName?.trim() ?? '',
    headers: rawSource?.rows.length === rows.length ? rawSource.headers : [],
    rows: rawSource?.rows.length === rows.length ? rawSource.rows : undefined,
  };
  // Quien importa solo actualiza y vincula registros que ve (la empresa por dominio, incluida).
  const linkScope = await sessionScope(user);
  if (entity === 'multi') {
    if (matchField) return crmError(400, 'invalid_match_field');
    return importMulti(user, rows, mode, linkScope, source, req.headers);
  }
  // Permisos por campo: lo que la persona no puede editar no entra por un CSV.
  const { restricted } = await fieldAccessFor(sessionFieldViewer(user), entity);
  const allowed = (list: Array<Record<string, unknown>>): Array<Record<string, unknown>> =>
    restricted.size
      ? list.map((r) => {
          const custom = r.custom as Record<string, string> | undefined;
          return custom ? { ...r, custom: Object.fromEntries(Object.entries(custom).filter(([k]) => !restricted.has(k))) } : r;
        })
      : list;
  // La clave tiene que ser una propiedad única de ese objeto que la persona edita (si no la ve, buscar
  // por ella diría qué valores existen).
  if (matchField && (!isUniqueEntity(entity) || !(await uniqueFieldDef(user.id, entity, matchField)) || restricted.has(matchField))) {
    return crmError(400, 'invalid_match_field');
  }
  try {
    const result =
      entity === 'contacts'
        ? await importContacts(user.id, allowed(sanitizeRows(rows, importContactRowSchema)) as MappedContactRow[], mode, { linkScope, source, matchField })
        : entity === 'companies'
          ? await importCompanies(user.id, allowed(sanitizeRows(rows, importCompanyRowSchema)) as MappedCompanyRow[], mode, { linkScope, source, matchField })
          : entity === 'deals'
            ? await importDeals(user.id, allowed(sanitizeRows(rows, importDealRowSchema)) as MappedDealRow[], mode, { linkScope, source, matchField })
            : entity === 'tickets'
              ? await importTickets(user.id, allowed(sanitizeRows(rows, importTicketRowSchema)) as MappedTicketRow[], mode, { linkScope, source })
              : // Actividades: sin propiedades propias; solo se asocian a registros que quien importa ve.
                await importActivities(user.id, sanitizeRows(rows, importActivityRowSchema) as MappedActivityRow[], mode, { linkScope, source });
    await logCrmAudit(user, 'import.file', {
      entity,
      count: result.created + result.updated,
      target: source.fileName,
      meta: { created: result.created, updated: result.updated, mode, file: source.fileName, ...(matchField ? { matchField } : {}) },
      headers: req.headers,
    });
    return NextResponse.json(result);
  } catch {
    return crmError(500, 'import_failed');
  }
}

/** Sin las propiedades propias que la persona no edita (permisos por campo). */
function withoutRestricted(list: Array<Record<string, unknown>>, restricted: { readonly size: number; has(key: string): boolean }): Array<Record<string, unknown>> {
  if (!restricted.size) return list;
  return list.map((r) => {
    const custom = r.custom as Record<string, string> | undefined;
    return custom ? { ...r, custom: Object.fromEntries(Object.entries(custom).filter(([k]) => !restricted.has(k))) } : r;
  });
}

/**
 * Varios objetos en un archivo: empresas primero, después contactos (a la
 * empresa de su fila), deals y tickets (a la empresa y al contacto de su fila). Cada
 * objeto queda como su import en el historial (con su deshacer); la respuesta
 * suma los tres y trae lo de cada uno.
 */
async function importMulti(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  rows: Array<Record<string, string>>,
  mode: 'skip' | 'update',
  linkScope: Awaited<ReturnType<typeof sessionScope>>,
  source: { actorId: string; fileName: string; headers: string[]; rows: string[][] | undefined },
  headers: Headers,
) {
  const parts = splitMultiRows(rows);
  if (!parts.companies.rows.length && !parts.contacts.rows.length && !parts.deals.rows.length && !parts.tickets.rows.length) {
    return crmError(400, 'invalid_input');
  }
  const viewer = sessionFieldViewer(user);
  const total: ImportResult = { total: rows.length, created: 0, updated: 0, skipped: 0, errors: [] };
  const objects: Partial<Record<MultiObject, Omit<ImportResult, 'errors'> & { errors: number }>> = {};
  try {
    for (const object of ['companies', 'contacts', 'deals', 'tickets'] as const) {
      const part = parts[object];
      if (!part.rows.length) continue;
      const { restricted } = await fieldAccessFor(viewer, object);
      const opts = { linkScope, source, rowNumbers: part.rowNumbers, matchCompanyByName: true };
      const result =
        object === 'companies'
          ? await importCompanies(user.id, withoutRestricted(sanitizeRows(part.rows, importCompanyRowSchema), restricted) as MappedCompanyRow[], mode, opts)
          : object === 'contacts'
            ? await importContacts(user.id, withoutRestricted(sanitizeRows(part.rows, importContactRowSchema), restricted) as MappedContactRow[], mode, opts)
            : object === 'deals'
              ? await importDeals(user.id, withoutRestricted(sanitizeRows(part.rows, importDealRowSchema), restricted) as MappedDealRow[], mode, opts)
              : await importTickets(user.id, withoutRestricted(sanitizeRows(part.rows, importTicketRowSchema), restricted) as MappedTicketRow[], mode, opts);
      total.created += result.created;
      total.updated += result.updated;
      total.skipped += result.skipped;
      total.errors.push(...result.errors.map((e) => labelMultiError(object, e)));
      objects[object] = { total: result.total, created: result.created, updated: result.updated, skipped: result.skipped, errors: result.errors.length };
      await logCrmAudit(user, 'import.file', {
        entity: object,
        count: result.created + result.updated,
        target: source.fileName,
        meta: { created: result.created, updated: result.updated, mode, file: source.fileName, multi: true },
        headers,
      });
    }
  } catch {
    return crmError(500, 'import_failed');
  }
  return NextResponse.json({ ...total, objects });
}
