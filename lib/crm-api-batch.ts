/**
 * Endpoints por lote de la API v1 del CRM (como /crm/v3/objects/<obj>/batch/*
 * de HubSpot): `POST /api/v1/crm/<objeto>/batch` con `{ action, inputs }`.
 *
 * Cada entrada corre el handler de un registro que ya existe (alta, lectura,
 * edición, borrado), así un lote aplica exactamente las mismas reglas que
 * una llamada suelta: visibilidad, permisos por campo, valores únicos,
 * webhooks y workflows. La key se valida y se cuenta una sola vez para todo el
 * lote (runWithApiAuth); las entradas corren en orden, una por una, y el fallo
 * de una no frena a las demás.
 *
 * `idProperty` (contactos, empresas y deals; como el de HubSpot): el `id` de
 * cada entrada es el valor de esa propiedad de valor único, no el id del
 * registro. Con él existe `upsert`: edita el registro que tiene el valor o,
 * si ninguno lo tiene, lo crea con ese valor. La búsqueda solo ve lo que ve
 * la key, y la propiedad tiene que ser visible para ella.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, runWithApiAuth, type ApiKeyAuth } from './api-auth';
import { hasScope } from './api-scopes';
import { apiFieldViewer, hiddenFieldsFor } from './crm-field-perms';
import { findByUniqueValue, uniqueFieldDef, type UniqueEntity } from './crm-unique';
import { apiScope, ownerScopeSql } from './crm-visibility';
import { logCrmAuditApi } from './crm-audit';

export const BATCH_MAX = 100;
export const BATCH_ACTIONS = ['create', 'read', 'update', 'delete', 'upsert'] as const;
export type BatchAction = (typeof BATCH_ACTIONS)[number];

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
type CollectionHandler = (req: NextRequest) => Promise<Response>;

export interface BatchHandlers {
  /** Nombre del objeto en la URL (contacts, companies…), para armar la URL de cada operación. */
  path: string;
  /** Objeto con propiedades de valor único: habilita `idProperty` y `upsert`. */
  entity?: UniqueEntity;
  create: CollectionHandler;
  read: Handler;
  update: Handler;
  delete: Handler;
}

const idInput = z.object({ id: z.string().trim().min(1).max(64) }).passthrough();
/** Con idProperty, el id es el valor de la propiedad (texto o número, hasta 500 caracteres como el resto). */
const valueInput = z.object({ id: z.union([z.string().trim().min(1).max(500), z.number().finite()]) }).passthrough();

const TABLE: Record<UniqueEntity, string> = { contacts: 'crm_contacts', companies: 'crm_companies', deals: 'crm_deals' };

/** Busca el registro por el valor de la propiedad única, dentro de lo que ve la key. */
type Resolver = (value: string | number) => Promise<string | null>;

const batchSchema = z.object({
  action: z.enum(BATCH_ACTIONS),
  /** Propiedad de valor único que identifica cada entrada (en vez del id del registro). */
  idProperty: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64).optional(),
  inputs: z.array(z.record(z.string(), z.unknown())).min(1).max(BATCH_MAX),
});

export interface BatchResult {
  index: number;
  status: number;
  id?: string;
  record?: unknown;
  error?: { code: string; message: string };
}

function innerRequest(path: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://batch.internal/api/v1/crm/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function resultFrom(index: number, res: Response, fallbackId?: string): Promise<BatchResult> {
  const json: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) {
    const id = json && typeof json === 'object' && typeof (json as { id?: unknown }).id === 'string' ? (json as { id: string }).id : fallbackId;
    return { index, status: res.status, ...(id ? { id } : {}), ...(json !== null ? { record: json } : {}) };
  }
  const err = (json as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  return {
    index,
    status: res.status,
    ...(fallbackId ? { id: fallbackId } : {}),
    error: {
      code: typeof err?.code === 'string' ? err.code : 'error',
      message: typeof err?.message === 'string' ? err.message : 'The operation failed.',
    },
  };
}

/**
 * Con idProperty: el id del registro que tiene el valor, o el alta (upsert) o
 * un 404 si ninguno lo tiene. Devuelve el id y lo que queda de la entrada, o
 * el resultado ya armado.
 */
async function resolveByValue(
  h: BatchHandlers,
  action: BatchAction,
  input: Record<string, unknown>,
  index: number,
  idProperty: string,
  resolve: Resolver,
): Promise<{ id: string; rest: Record<string, unknown> } | BatchResult> {
  const parsed = valueInput.safeParse(input);
  if (!parsed.success) return { index, status: 400, error: { code: 'invalid_input', message: `Each input needs an "id" with the value of ${idProperty}.` } };
  const { id: value, ...rest } = parsed.data;
  const id = await resolve(value);
  if (id) return { id, rest };
  if (action !== 'upsert') return { index, status: 404, error: { code: 'not_found', message: `No record has that value of ${idProperty}.` } };
  // Ninguno lo tiene: se crea con el valor en la propiedad.
  const custom = rest.custom && typeof rest.custom === 'object' && !Array.isArray(rest.custom) ? (rest.custom as Record<string, unknown>) : {};
  return resultFrom(index, await h.create(innerRequest(h.path, 'POST', { ...rest, custom: { ...custom, [idProperty]: value } })));
}

/** Corre una entrada del lote con el handler de un registro. */
async function runOne(
  h: BatchHandlers,
  action: BatchAction,
  input: Record<string, unknown>,
  index: number,
  byValue?: { idProperty: string; resolve: Resolver },
): Promise<BatchResult> {
  if (action === 'create') return resultFrom(index, await h.create(innerRequest(h.path, 'POST', input)));
  let id: string;
  let rest: Record<string, unknown>;
  if (byValue) {
    const r = await resolveByValue(h, action, input, index, byValue.idProperty, byValue.resolve);
    if ('index' in r) return r;
    ({ id, rest } = r);
  } else {
    const parsed = idInput.safeParse(input);
    if (!parsed.success) return { index, status: 400, error: { code: 'invalid_input', message: 'Each input needs an "id".' } };
    ({ id, ...rest } = parsed.data);
  }
  const ctx = { params: Promise.resolve({ id }) };
  const url = `${h.path}/${encodeURIComponent(id)}`;
  if (action === 'read') return resultFrom(index, await h.read(innerRequest(url, 'GET'), ctx), id);
  if (action === 'update' || action === 'upsert') return resultFrom(index, await h.update(innerRequest(url, 'PATCH', rest), ctx), id);
  return resultFrom(index, await h.delete(innerRequest(url, 'DELETE'), ctx), id);
}

/**
 * Handler de `POST /api/v1/crm/<objeto>/batch`, con la key ya validada con
 * crm:read por la ruta. Leer pide crm:read; crear,
 * editar y borrar, crm:write. Responde 200 si todo salió bien y 207 si alguna
 * entrada falló (cada resultado trae su status y su error).
 */
export async function handleBatch(req: NextRequest, auth: ApiKeyAuth, h: BatchHandlers): Promise<NextResponse> {
  const body: unknown = await req.json().catch(() => null);
  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    const tooMany = parsed.error.issues.some((i) => i.path[0] === 'inputs' && i.code === 'too_big');
    return tooMany
      ? apiError(400, 'too_many_inputs', `A batch takes at most ${BATCH_MAX} inputs.`)
      : apiError(400, 'invalid_input', 'The body needs "action" (create, read, update, delete or upsert) and "inputs" (1 to 100 objects).');
  }
  const { action, inputs, idProperty } = parsed.data;
  if (action !== 'read' && !hasScope(auth.scopes, 'crm:write')) {
    return apiError(403, 'insufficient_scope', 'This API key is missing the "crm:write" scope.');
  }
  if (action === 'upsert' && !idProperty) {
    return apiError(400, 'invalid_input', 'An upsert needs "idProperty": a unique value property that identifies each input.');
  }

  let byValue: { idProperty: string; resolve: Resolver } | undefined;
  if (idProperty && action !== 'create') {
    const entity = h.entity;
    const def = entity ? await uniqueFieldDef(auth.user.id, entity, idProperty) : null;
    // Una propiedad oculta para la key no sirve de clave: buscar por ella diría qué valores existen.
    if (!entity || !def || (await hiddenFieldsFor(apiFieldViewer(auth), entity)).has(idProperty)) {
      return apiError(400, 'invalid_id_property', `${idProperty} is not a unique value property of this object.`);
    }
    const scope = ownerScopeSql(TABLE[entity], await apiScope(auth));
    byValue = {
      idProperty,
      resolve: async (value) => (await findByUniqueValue(auth.user.id, entity, def, value, { scope }))?.id ?? null,
    };
  }

  const results: BatchResult[] = [];
  await runWithApiAuth(auth, async () => {
    for (let i = 0; i < inputs.length; i++) results.push(await runOne(h, action, inputs[i], i, byValue));
  });
  const failed = results.filter((r) => r.status >= 400).length;
  // Registro de auditoría: un evento por lote que escribe (los borrados ya quedan uno por registro).
  if (action !== 'read' && action !== 'delete' && results.length > failed) {
    await logCrmAuditApi(auth, 'records.api_batch', { entity: h.path, count: results.length - failed, meta: { batch: action }, headers: req.headers });
  }
  return NextResponse.json({ action, results, succeeded: results.length - failed, failed }, { status: failed ? 207 : 200 });
}
