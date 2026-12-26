/**
 * CRM — tarjetas de app de la ficha (las app cards / CRM cards de HubSpot).
 * Server-only. El formato de la respuesta y su limpieza: lib/crm-app-cards-shared.ts.
 *
 * Un admin arma en Ajustes › Ficha de registro una tarjeta de tipo app con la
 * URL de su sistema. Cuando alguien abre la ficha, la tarjeta pide su
 * contenido a /api/crm/app-cards y este módulo:
 * 1. busca la tarjeta en la vista que le toca a esa persona (si no la ve, no existe);
 * 2. comprueba que la persona ve el registro;
 * 3. llama a la URL con GET, sumando a la query los mismos parámetros que
 *    manda HubSpot (associatedObjectType, associatedObjectId, portalId,
 *    userId, userEmail y algunas propiedades del registro), firmado con el
 *    secreto de la tarjeta: `Zerosoft-Signature: t=<unix>,v1=<hex>` con
 *    v1 = HMAC-SHA256(secreto, `${t}.${url}`) (la URL completa del pedido);
 * 4. devuelve lo que la app contestó, limpio.
 *
 * La salida va solo a hosts públicos y con la IP fijada (lib/safe-fetch.ts,
 * pinDns), sin seguir redirecciones, con timeout de 5 s y hasta 256 KB.
 */
import { createHmac, randomBytes } from 'crypto';
import { getDb, type Db } from './db';
import { open, seal } from './secret-box';
import { readTextCapped, safeFetch, UnsafeUrlError } from './safe-fetch';
import { resolveRecordLayout } from './crm-record-layout';
import { sessionFieldViewer } from './crm-field-perms';
import { canSeeOwnedRow, canSeeRecord, type OwnerScope } from './crm-visibility';
import { isObjectRecordEntity, placedCustomCards, type RecordLayoutEntity } from './crm-record-layout-shared';
import { parseAppCardResponse, type AppCardContent, type AppCardError } from './crm-app-cards-shared';
import type { TeamRole } from './teams';

export const APP_CARD_TIMEOUT_MS = 5000;
const MAX_BYTES = 256 * 1024;

export type AppCardFetch = { kind: 'ok'; content: AppCardContent } | { kind: 'error'; code: AppCardError; status?: number };

export interface AppCardViewer {
  /** Workspace. */
  id: string;
  role: TeamRole;
  email: string;
  actingUser?: { id: string; email?: string | null } | null;
}

/** El secreto de firma de una tarjeta (`zsac_…`), creado la primera vez que se pide. `rotate` lo reemplaza. */
export async function appCardSecret(workspaceId: string, cardId: string, opts: { rotate?: boolean } = {}, db: Db = getDb()): Promise<string> {
  if (!opts.rotate) {
    const row = (await db.prepare('SELECT secret FROM crm_app_card_secrets WHERE user_id = ? AND card_id = ?').get(workspaceId, cardId)) as
      | { secret: string }
      | undefined;
    if (row) return open(row.secret);
  }
  const secret = `zsac_${randomBytes(24).toString('base64url')}`;
  if (opts.rotate) {
    await db
      .prepare(
        `INSERT INTO crm_app_card_secrets (user_id, card_id, secret) VALUES (?, ?, ?)
         ON CONFLICT(user_id, card_id) DO UPDATE SET secret = excluded.secret, created_at = datetime('now')`,
      )
      .run(workspaceId, cardId, seal(secret));
    return secret;
  }
  // Dos pedidos a la vez: gana el primero y los dos devuelven el mismo.
  await db.prepare('INSERT OR IGNORE INTO crm_app_card_secrets (user_id, card_id, secret) VALUES (?, ?, ?)').run(workspaceId, cardId, seal(secret));
  const row = (await db.prepare('SELECT secret FROM crm_app_card_secrets WHERE user_id = ? AND card_id = ?').get(workspaceId, cardId)) as {
    secret: string;
  };
  return open(row.secret);
}

/** Firma de un pedido, como la de los webhooks: `t=<unix>,v1=<hex>`. */
export function signAppCardRequest(secret: string, url: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${url}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

/** Tipo de objeto como lo nombra HubSpot en associatedObjectType. */
const OBJECT_TYPE: Record<string, string> = { contacts: 'CONTACT', companies: 'COMPANY', deals: 'DEAL', leads: 'LEAD' };

/**
 * Lo que la app recibe del registro: su tipo e id y algunas propiedades para
 * encontrarlo en su sistema. null si no existe en el workspace o la persona no lo ve.
 */
async function recordParams(
  workspaceId: string,
  entity: RecordLayoutEntity,
  id: string,
  scope: OwnerScope | undefined,
  db: Db,
): Promise<Record<string, string> | null> {
  if (entity === 'contacts') {
    if (!(await canSeeRecord(workspaceId, 'crm_contacts', id, scope, db))) return null;
    const r = (await db.prepare('SELECT email, first_name, last_name FROM crm_contacts WHERE id = ? AND user_id = ?').get(id, workspaceId)) as {
      email: string;
      first_name: string;
      last_name: string;
    };
    return { email: r.email, firstname: r.first_name, lastname: r.last_name };
  }
  if (entity === 'companies') {
    if (!(await canSeeRecord(workspaceId, 'crm_companies', id, scope, db))) return null;
    const r = (await db.prepare('SELECT name, domain FROM crm_companies WHERE id = ? AND user_id = ?').get(id, workspaceId)) as { name: string; domain: string };
    return { name: r.name, domain: r.domain };
  }
  if (entity === 'deals') {
    if (!(await canSeeRecord(workspaceId, 'crm_deals', id, scope, db))) return null;
    const r = (await db.prepare('SELECT name FROM crm_deals WHERE id = ? AND user_id = ?').get(id, workspaceId)) as { name: string };
    return { dealname: r.name };
  }
  if (entity === 'leads') {
    if (!(await canSeeOwnedRow(workspaceId, 'crm_leads', id, scope, db))) return null;
    const r = (await db.prepare('SELECT name FROM crm_leads WHERE id = ? AND user_id = ?').get(id, workspaceId)) as { name: string };
    return { name: r.name };
  }
  if (isObjectRecordEntity(entity)) {
    const objectId = entity.slice(4);
    const r = (await db.prepare('SELECT name FROM crm_object_records WHERE id = ? AND user_id = ? AND object_id = ?').get(id, workspaceId, objectId)) as
      | { name: string }
      | undefined;
    if (!r || !(await canSeeOwnedRow(workspaceId, 'crm_object_records', id, scope, db))) return null;
    return { objectTypeId: objectId, name: r.name };
  }
  return null;
}

export class AppCardNotFound extends Error {}

/**
 * Contenido de una tarjeta de app para esta persona en este registro. Tira
 * AppCardNotFound si la tarjeta no está en su vista o no ve el registro.
 */
export async function fetchAppCard(
  viewer: AppCardViewer,
  scope: OwnerScope | undefined,
  entity: RecordLayoutEntity,
  recordId: string,
  cardId: string,
  db: Db = getDb(),
): Promise<AppCardFetch> {
  const layout = await resolveRecordLayout(sessionFieldViewer(viewer), entity, db);
  const card = placedCustomCards(layout).find((c) => c.id === cardId && c.type === 'app');
  if (!card) throw new AppCardNotFound();
  const params = await recordParams(viewer.id, entity, recordId, scope, db);
  if (!params) throw new AppCardNotFound();
  if (!card.url) return { kind: 'error', code: 'not_configured' };

  let url: URL;
  try {
    url = new URL(card.url);
  } catch {
    return { kind: 'error', code: 'not_configured' };
  }
  const person = viewer.actingUser ?? null;
  const query: Record<string, string> = {
    associatedObjectType: OBJECT_TYPE[entity] ?? 'OBJECT',
    associatedObjectId: recordId,
    portalId: viewer.id,
    userId: person?.id ?? viewer.id,
    userEmail: (person ? person.email : viewer.email) ?? '',
    ...params,
  };
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const href = url.toString();
  const secret = await appCardSecret(viewer.id, card.id, {}, db);
  let res: Response;
  try {
    res = await safeFetch(
      href,
      {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': 'Zerosoft-AppCards/1',
          'zerosoft-card': card.id,
          'zerosoft-signature': signAppCardRequest(secret, href),
        },
      },
      APP_CARD_TIMEOUT_MS,
      { pinDns: true },
    );
  } catch (err) {
    if (err instanceof UnsafeUrlError) return { kind: 'error', code: 'unsafe_url' };
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'error', code: 'timeout' };
    if ((err as { code?: string })?.code === 'EPRIVATEHOST') return { kind: 'error', code: 'unsafe_url' };
    return { kind: 'error', code: 'unreachable' };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return { kind: 'error', code: 'http_error', status: res.status };
  }
  let body: unknown;
  try {
    body = JSON.parse(await readTextCapped(res, MAX_BYTES));
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') return { kind: 'error', code: 'timeout' };
    return { kind: 'error', code: 'bad_response' };
  }
  const content = parseAppCardResponse(body);
  return content ? { kind: 'ok', content } : { kind: 'error', code: 'bad_response' };
}
