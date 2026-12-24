/**
 * Track — avisos push en el navegador, la app de escritorio y la app instalada
 * en el teléfono (PWA), como los avisos push de Linear: en los ajustes de
 * avisos de cada persona, prendido o apagado y un tipo de aviso por casilla
 * (los mismos que Slack: asignaciones, menciones, comentarios, cambios de
 * estado y recordatorios, que incluyen los avisos de vencimiento y de SLA).
 *
 * Usa la suscripción del navegador de toda la suite (groups_push_subscriptions
 * y el service worker de public/sw.js, lib/groups-push.ts): el servidor guarda
 * el aviso (groups_notifications) y manda un push vacío con firma VAPID; el
 * service worker pide los avisos pendientes con la sesión y los muestra. El
 * texto nunca pasa por el servicio de push. La fila pendiente guarda el id del
 * aviso de Track en chat_id: al entregarla se vuelve a mirar que siga sin leer
 * y que la persona todavía vea lo que nombra (takePending); si ya lo leyó en
 * la app, no se muestra.
 *
 * Envío: el cron de cada minuto (sendTrackPushNotifications) reclama la
 * ventana de cada persona moviendo track_notify_prefs.push_cursor_at con
 * compare-and-set, igual que los DMs de Slack. Cada aviso pasa por el acceso
 * de hoy (lib/notification-access). Va a todos los navegadores de la persona,
 * cada uno en el workspace donde lo suscribió (el service worker pide con esa
 * sesión). Como mucho PUSH_MAX_PER_RUN por minuto y lo más importante primero;
 * todo va en un solo push por navegador (el service worker trae varios por
 * pedido), así no aparecen avisos vacíos.
 *
 * Configuración: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT (sin
 * ellas no sale nada y los ajustes lo dicen). Server-only.
 */
import { randomUUID } from 'crypto';
import { getDb } from './db';
import { sendPush, vapidKeys } from './groups-push';
import { issueIdOf, notificationAccess } from './notification-access';
import { DEFAULT_EMAIL_MODE, describeItem, mailLocale, type TrackMailItem, type TrackMailLocale } from './track-notify';
import { dmCategory, parseDmTypes, SLACK_DM_TYPES, type SlackDmType } from './track-slack-dm';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';

export const PUSH_TYPES = SLACK_DM_TYPES;
export type PushType = SlackDmType;

/** Margen antes de mandar un aviso: el que se está guardando justo ahora entra en la próxima vuelta. */
export const PUSH_DELAY_MS = 5_000;
/** Tope de avisos push por persona y vuelta del cron (el resto queda en la bandeja); el service worker trae 5 por push. */
export const PUSH_MAX_PER_RUN = 5;
/** Cuántos avisos de un minuto se miran por persona. */
const PUSH_SCAN = 500;
/** Qué va primero cuando hay más que el tope. */
const PRIORITY: Record<PushType, number> = { assigned: 0, mentions: 1, reminders: 2, comments: 3, status: 4 };

/** Avisos de Track que pueden salir por push (los mismos que por Slack). */
const PUSH_SOURCES = ['track_issue', 'track_comment', 'track_sla', 'track_plan', 'track_initiative'];
const PUSH_ROWS = `n.source_type IN (${PUSH_SOURCES.map((s) => `'${s}'`).join(', ')}) AND n.read_at IS NULL AND (n.snoozed_until IS NULL OR n.snoozed_until <= ?)`;

type SlaStrings = typeof en.slackDm.message;
const SLA: Record<TrackMailLocale, SlaStrings> = {
  en: en.slackDm.message,
  es: { ...en.slackDm.message, ...es.slackDm.message },
  pt: { ...en.slackDm.message, ...pt.slackDm.message },
};

// ---------- Preferencias ----------

export interface TrackPushPrefs {
  enabled: boolean;
  types: PushType[];
  locale: TrackMailLocale | null;
}

export async function getPushPrefs(userId: string): Promise<TrackPushPrefs> {
  const row = (await getDb()
    .prepare('SELECT push_enabled, push_types, locale FROM track_notify_prefs WHERE user_id = ?')
    .get(userId)) as { push_enabled: number | null; push_types: string | null; locale: string | null } | undefined;
  return { enabled: row?.push_enabled === 1, types: parseDmTypes(row?.push_types), locale: row?.locale ? mailLocale(row.locale) : null };
}

/**
 * Guarda prendido/apagado y tipos. Al prender, el cursor arranca ahora: no
 * llega de golpe lo viejo. Una fila nueva nace con el email apagado (como sin fila).
 */
export async function setPushPrefs(userId: string, input: { enabled?: boolean; types?: PushType[]; locale?: string | null }, now = new Date()): Promise<TrackPushPrefs> {
  const ts = now.toISOString();
  const enabled = input.enabled === undefined ? null : input.enabled ? 1 : 0;
  const types = input.types === undefined ? null : JSON.stringify(PUSH_TYPES.filter((t) => input.types!.includes(t)));
  const locale = input.locale ? mailLocale(input.locale) : null;
  await getDb()
    .prepare(
      `INSERT INTO track_notify_prefs (user_id, email_mode, locale, push_enabled, push_types, push_cursor_at, updated_at)
       VALUES (?, ?, ?, COALESCE(?, 0), ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         locale = COALESCE(track_notify_prefs.locale, excluded.locale),
         push_cursor_at = CASE WHEN ? = 1 AND track_notify_prefs.push_enabled != 1 THEN excluded.push_cursor_at ELSE track_notify_prefs.push_cursor_at END,
         push_enabled = COALESCE(?, track_notify_prefs.push_enabled),
         push_types = COALESCE(?, track_notify_prefs.push_types),
         updated_at = excluded.updated_at`,
    )
    .run(userId, DEFAULT_EMAIL_MODE, locale, enabled, types, ts, ts, enabled, enabled, types);
  return getPushPrefs(userId);
}

/** Cuántos navegadores suscriptos tiene la persona (en todos sus workspaces). */
export async function countPushDevices(personId: string): Promise<number> {
  const r = (await getDb().prepare('SELECT COUNT(*) AS c FROM groups_push_subscriptions WHERE person_id = ?').get(personId)) as { c: number };
  return Number(r.c);
}

// ---------- El aviso ----------

/** Casilla de un aviso, o null si no sale por push (las vistas suscriptas van por su propio canal). */
export function pushCategory(n: { type: string; source_type?: string | null }): PushType | null {
  const c = dmCategory(n);
  return c && c !== 'views' ? c : null;
}

/** Título y texto del aviso: la línea de la bandeja y el título de hoy del issue (o el detalle del cambio). */
export function pushMessage(item: TrackMailItem, locale: TrackMailLocale, current?: { title: string } | null): { title: string; body: string } {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(item.meta || '{}') as Record<string, unknown>;
  } catch {
    meta = {};
  }
  const identifier = String(meta.issueIdentifier ?? '');
  const title =
    item.source_type === 'track_sla' ? (meta.kind === 'sla_breach' ? SLA[locale].slaBreach : SLA[locale].slaRisk).replace('{identifier}', identifier) : describeItem(item, locale);
  const body = (current && item.type !== 'status_change' ? current.title : (item.body ?? '')).trim();
  return { title: title.slice(0, 120), body: body.slice(0, 240) };
}

/** Link del aviso dentro de la app (el service worker solo abre links internos). */
export function pushUrl(item: { href: string | null }, locale: TrackMailLocale): string {
  const href = item.href && item.href.startsWith('/app/track') ? item.href : '/app/track/inbox';
  return `/${locale}${href}`;
}

/**
 * ¿Sigue valiendo el aviso de Track que guarda una fila pendiente? Sin leer,
 * sin posponer y visible para la persona hoy. Lo usa takePending al entregar.
 */
export async function trackPushStillWanted(personId: string, notificationId: string, now = new Date()): Promise<boolean> {
  const n = (await getDb()
    .prepare('SELECT id, source_type, source_id, href, read_at, snoozed_until FROM notifications WHERE id = ? AND user_id = ?')
    .get(notificationId, personId)) as { id: string; source_type: string | null; source_id: string | null; href: string | null; read_at: string | null; snoozed_until: string | null } | undefined;
  if (!n || n.read_at) return false;
  if (n.snoozed_until && n.snoozed_until > now.toISOString()) return false;
  const access = await notificationAccess(personId, [{ id: n.id, source_type: n.source_type, source_id: n.source_id, href: n.href }]);
  return !access.hidden.has(n.id);
}

// ---------- Envío ----------

/**
 * Avisos push de Track (cron de cada minuto). Devuelve a cuántos navegadores
 * se mandó. Cada persona se reclama moviendo push_cursor_at (compare-and-set):
 * dos corridas a la vez no mandan nada dos veces. Sin claves VAPID no hace nada.
 */
export async function sendTrackPushNotifications(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const keys = vapidKeys();
  if (!keys) return 0;
  const now = opts.now ?? new Date();
  const nowTs = now.toISOString();
  const cutoff = new Date(now.getTime() - PUSH_DELAY_MS).toISOString();
  const deadline = Date.now() + (opts.budgetMs ?? 15_000);
  const db = getDb();
  const users = (await db
    .prepare(
      `SELECT p.user_id, p.push_cursor_at, p.push_types, p.locale FROM track_notify_prefs p
       WHERE p.push_enabled = 1
         AND EXISTS (SELECT 1 FROM groups_push_subscriptions s WHERE s.person_id = p.user_id)
         AND EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_id = p.user_id AND ${PUSH_ROWS} AND n.created_at > COALESCE(p.push_cursor_at, '') AND n.created_at <= ?
         )
       LIMIT ?`,
    )
    .all(nowTs, cutoff, Math.min(Math.max(opts.limit ?? 200, 1), 1000))) as Array<{ user_id: string; push_cursor_at: string | null; push_types: string | null; locale: string | null }>;
  let sent = 0;
  for (const u of users) {
    if (Date.now() > deadline) break;
    const claimed = await db
      .prepare("UPDATE track_notify_prefs SET push_cursor_at = ? WHERE user_id = ? AND push_enabled = 1 AND COALESCE(push_cursor_at, '') = ?")
      .run(cutoff, u.user_id, u.push_cursor_at ?? '');
    if (!claimed.changes) continue;
    const types = parseDmTypes(u.push_types);
    const rows = (await db
      .prepare(
        `SELECT n.id, n.type, n.source_type, n.source_id, n.title, n.body, n.href, n.meta, n.created_at FROM notifications n
         WHERE n.user_id = ? AND ${PUSH_ROWS} AND n.created_at > ? AND n.created_at <= ?
         ORDER BY n.created_at ASC, n.id ASC LIMIT ?`,
      )
      .all(u.user_id, nowTs, u.push_cursor_at ?? '', cutoff, PUSH_SCAN)) as TrackMailItem[];
    const wanted = rows
      .map((r) => ({ r, c: pushCategory(r) }))
      .filter((x): x is { r: TrackMailItem; c: PushType } => x.c !== null && types.includes(x.c))
      .sort((a, b) => PRIORITY[a.c] - PRIORITY[b.c] || a.r.created_at.localeCompare(b.r.created_at))
      .map((x) => x.r);
    if (!wanted.length) continue;
    const access = await notificationAccess(
      u.user_id,
      wanted.map((r) => ({ id: r.id, source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href })),
    );
    const visible = wanted.filter((r) => !access.hidden.has(r.id)).slice(0, PUSH_MAX_PER_RUN);
    if (!visible.length) continue;
    const subs = (await db.prepare('SELECT id, user_id, endpoint FROM groups_push_subscriptions WHERE person_id = ?').all(u.user_id)) as Array<{
      id: string;
      user_id: string;
      endpoint: string;
    }>;
    if (!subs.length) continue;
    const locale = mailLocale(u.locale);
    const insert = db.prepare('INSERT INTO groups_notifications (id, user_id, person_id, chat_id, title, body, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    // Una fila por aviso y por workspace donde la persona tiene navegadores (el service worker pide con esa sesión).
    for (const ws of new Set(subs.map((s) => s.user_id))) {
      for (const r of visible) {
        const issueId = issueIdOf({ source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href });
        const m = pushMessage(r, locale, issueId ? (access.issues.get(issueId) ?? null) : null);
        await insert.run(randomUUID(), ws, u.user_id, r.id, m.title, m.body, pushUrl(r, locale), nowTs);
      }
    }
    // Un solo push por navegador: el service worker trae los pendientes de una vez.
    for (const s of subs) {
      const res = await sendPush(s.endpoint, keys);
      if (res === 'gone') await db.prepare('DELETE FROM groups_push_subscriptions WHERE id = ?').run(s.id);
      else if (res === 'error') await db.prepare("UPDATE groups_push_subscriptions SET last_error = 'push_failed' WHERE id = ?").run(s.id);
      else sent++;
    }
  }
  return sent;
}
