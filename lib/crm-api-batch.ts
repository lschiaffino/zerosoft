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
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, runWithApiAuth, type ApiKeyAuth } from './api-auth';
import { hasScope } from './api-scopes';

export const BATCH_MAX = 100;
export const BATCH_ACTIONS = ['create', 'read', 'update', 'delete'] as const;
export type BatchAction = (typeof BATCH_ACTIONS)[number];

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
type CollectionHandler = (req: NextRequest) => Promise<Response>;

export interface BatchHandlers {
  /** Nombre del objeto en la URL (contacts, companies…), para armar la URL de cada operación. */
  path: string;
  create: CollectionHandler;
  read: Handler;
  update: Handler;
  delete: Handler;
}

const idInput = z.object({ id: z.string().trim().min(1).max(64) }).passthrough();

const batchSchema = z.object({
  action: z.enum(BATCH_ACTIONS),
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

/** Corre una entrada del lote con el handler de un registro. */
async function runOne(h: BatchHandlers, action: BatchAction, input: Record<string, unknown>, index: number): Promise<BatchResult> {
  if (action === 'create') return resultFrom(index, await h.create(innerRequest(h.path, 'POST', input)));
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return { index, status: 400, error: { code: 'invalid_input', message: 'Each input needs an "id".' } };
  const { id, ...rest } = parsed.data;
  const ctx = { params: Promise.resolve({ id }) };
  const url = `${h.path}/${encodeURIComponent(id)}`;
  if (action === 'read') return resultFrom(index, await h.read(innerRequest(url, 'GET'), ctx), id);
  if (action === 'update') return resultFrom(index, await h.update(innerRequest(url, 'PATCH', rest), ctx), id);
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
      : apiError(400, 'invalid_input', 'The body needs "action" (create, read, update or delete) and "inputs" (1 to 100 objects).');
  }
  const { action, inputs } = parsed.data;
  if (action !== 'read' && !hasScope(auth.scopes, 'crm:write')) {
    return apiError(403, 'insufficient_scope', 'This API key is missing the "crm:write" scope.');
  }

  const results: BatchResult[] = [];
  await runWithApiAuth(auth, async () => {
    for (let i = 0; i < inputs.length; i++) results.push(await runOne(h, action, inputs[i], i));
  });
  const failed = results.filter((r) => r.status >= 400).length;
  return NextResponse.json({ action, results, succeeded: results.length - failed, failed }, { status: failed ? 207 : 200 });
}
