/**
 * Crew: la clave propia del modelo de cada workspace (Anthropic para Claude Code, OpenAI para Codex). Server-only.
 *
 * - La guardan y la borran dueñas y admins del workspace; el resto ve solo si hay una, sus últimos 4 caracteres, quién
 *   la puso y cuándo. El valor nunca vuelve al navegador.
 * - Se guarda cifrada (secret-box) y se descifra solo al arrancar una tarea, para el entorno de su VM, y para sacarla
 *   de la salida del agente (redact).
 * - Con una guardada, las tareas del workspace corren con ella (y lo que gasten lo cobra el proveedor a esa cuenta);
 *   sin ninguna, con la del servidor si la hay.
 */
import { getDb } from '../db';
import { open, seal } from '../secret-box';
import type { CrewActor } from './core';
import { CrewError, MODEL_PROVIDERS, cleanModelKey, keyHint, type ModelKeyDto, type ModelKeys, type ModelProvider } from './types';

const db = () => getDb();

/** Las claves del workspace, descifradas (las que no se pueden descifrar no cuentan). */
export async function workspaceModelKeys(ws: string): Promise<ModelKeys> {
  const rows = (await db().prepare('SELECT provider, secret FROM crew_model_keys WHERE workspace_id = ?').all(ws)) as Array<{ provider: string; secret: string }>;
  const keys: ModelKeys = {};
  for (const r of rows) {
    if (!(MODEL_PROVIDERS as readonly string[]).includes(r.provider)) continue;
    const key = open(r.secret);
    if (key) keys[r.provider as ModelProvider] = key;
  }
  return keys;
}

/** Lo que se muestra de cada clave (sin el valor) y si quien mira puede cambiarlas. */
export async function listModelKeys(actor: CrewActor): Promise<{ keys: ModelKeyDto[]; canEdit: boolean }> {
  const rows = (await db()
    .prepare(
      `SELECT k.provider, k.hint, k.updated_at, u.name AS by_name, u.email AS by_email FROM crew_model_keys k
       LEFT JOIN users u ON u.id = k.updated_by WHERE k.workspace_id = ?`,
    )
    .all(actor.ws)) as Array<{ provider: string; hint: string; updated_at: string; by_name: string | null; by_email: string | null }>;
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  const keys = MODEL_PROVIDERS.map((provider): ModelKeyDto => {
    const r = byProvider.get(provider);
    return r
      ? { provider, set: true, hint: r.hint, updatedAt: r.updated_at, updatedBy: r.by_name || r.by_email || '' }
      : { provider, set: false, hint: '', updatedAt: null, updatedBy: '' };
  });
  return { keys, canEdit: !!actor.admin };
}

/** Guarda (o reemplaza) la clave de un proveedor. Solo dueñas y admins; una clave con otra forma da invalid_key. */
export async function saveModelKey(actor: CrewActor, provider: ModelProvider, raw: string): Promise<ModelKeyDto> {
  if (!actor.admin) throw new CrewError('forbidden', 403);
  if (!(MODEL_PROVIDERS as readonly string[]).includes(provider)) throw new CrewError('invalid_input', 400);
  const key = cleanModelKey(provider, raw);
  if (!key) throw new CrewError('invalid_key', 400);
  const ts = new Date().toISOString();
  const hint = keyHint(key);
  await db()
    .prepare(
      `INSERT INTO crew_model_keys (workspace_id, provider, secret, hint, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id, provider) DO UPDATE SET secret = excluded.secret, hint = excluded.hint, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
    .run(actor.ws, provider, seal(key), hint, actor.person, ts);
  return { provider, set: true, hint, updatedAt: ts, updatedBy: actor.name };
}

/** Borra la clave de un proveedor: las tareas que arranquen después vuelven a la del servidor (si hay). */
export async function deleteModelKey(actor: CrewActor, provider: ModelProvider): Promise<ModelKeyDto> {
  if (!actor.admin) throw new CrewError('forbidden', 403);
  if (!(MODEL_PROVIDERS as readonly string[]).includes(provider)) throw new CrewError('invalid_input', 400);
  await db().prepare('DELETE FROM crew_model_keys WHERE workspace_id = ? AND provider = ?').run(actor.ws, provider);
  return { provider, set: false, hint: '', updatedAt: null, updatedBy: '' };
}
