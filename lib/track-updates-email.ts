/**
 * Track — resumen de updates por email (como el resumen diario de Pulse en
 * Linear): los updates nuevos de los projects e iniciativas que la persona
 * sigue (lo de "Para mí" en Track › Updates), diario o semanal (el lunes), a
 * la mañana de su zona horaria (entre las 8 y las 11), y solo si hay algo.
 *
 * El acceso se mira al mandarlo, como lo arma la sesión: el workspace activo,
 * sin Track si el workspace pide dos pasos y la persona no los tiene, si le
 * apagaron la app o si es invitada (no ve planificación). Los updates salen
 * de listPulse con la persona como quien mira. Lleva la baja de un clic
 * firmada (lib/track-updates-email-unsub.ts). Sale del tick horario. Nunca
 * se loguean nombres ni textos. Server-only.
 *
 * El mismo resumen llega también como un aviso en la bandeja de Track (como el
 * Pulse de Linear), que abre Track › Updates. Cada persona elige por dónde le
 * llega (prefs.inbox, prefs.email); la baja del email apaga solo el email.
 */
import { createTranslator } from 'next-intl';
import { getDb, getUserById, type UserRow } from './db';
import type { TeamRow } from './schema/types';
import { appSender, emailAccepted, emailContentKey, escapeHtml, renderBrandedHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { mfaEnabled } from './account-security';
import { resolveWorkspace } from './teams';
import { teamKeyed, userCanUseApp } from './workspace';
import { blockedAppsFor } from './workspace-apps';
import { localDayIn, localHourIn } from './track-recurrence';
import { cleanTimeZone } from './daily-brief';
import { runAsTrackViewer, trackVisibleSql } from './track-access';
import { listPulse, type PulseItem } from './track-pulse';
import { importedAuthor } from './track-planning-core';
import type { WorkspaceScope } from './track-plans';
import { updatesUnsubscribeHeaders, updatesUnsubscribeLinks } from './track-updates-email-unsub';
import { createNotification } from './notifications';
import { localized } from './notification-copy';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';

type Locale = 'en' | 'es' | 'pt';
const MESSAGES = { en, es, pt } as const;

export const UPDATES_EMAIL_FREQUENCIES = ['off', 'daily', 'weekly'] as const;
export type UpdatesEmailFrequency = (typeof UPDATES_EMAIL_FREQUENCIES)[number];

export const UPDATES_EMAIL_FIRST_HOUR = 8;
export const UPDATES_EMAIL_LAST_HOUR = 11;
/** Cuántos updates van en el email (el resto, con un link a Track › Updates). */
export const UPDATES_EMAIL_MAX = 20;

export function parseUpdatesFrequency(raw: unknown): UpdatesEmailFrequency | null {
  return typeof raw === 'string' && (UPDATES_EMAIL_FREQUENCIES as readonly string[]).includes(raw) ? (raw as UpdatesEmailFrequency) : null;
}

/** Cada cuánto y por dónde: un aviso en la bandeja de Track y/o un email. */
export interface UpdatesPrefs {
  frequency: UpdatesEmailFrequency;
  inbox: boolean;
  email: boolean;
}

/** Sin fila: apagado, y al prenderlo llega a la bandeja y por email. */
export async function updatesPrefs(userId: string): Promise<UpdatesPrefs> {
  const row = (await getDb().prepare('SELECT frequency, inbox, email FROM track_updates_email_prefs WHERE user_id = ?').get(userId)) as
    | { frequency: string; inbox: number | null; email: number | null }
    | undefined;
  return { frequency: parseUpdatesFrequency(row?.frequency) ?? 'off', inbox: row ? row.inbox !== 0 : true, email: row ? row.email !== 0 : true };
}

export async function updatesEmailFrequency(userId: string): Promise<UpdatesEmailFrequency> {
  return (await updatesPrefs(userId)).frequency;
}

/** Prendido de verdad: con una frecuencia y al menos un lugar a donde llegar. */
function prefsOn(p: UpdatesPrefs): boolean {
  return p.frequency !== 'off' && (p.inbox || p.email);
}

/** Lo que mira hacia atrás el primer email de un workspace (o el primero al prenderlo de nuevo). */
function lookbackMs(frequency: UpdatesEmailFrequency): number {
  return (frequency === 'weekly' ? 7 : 1) * 86_400_000;
}

/** Un envío pendiente más viejo que esto ya no lo frena la clave de Resend (dura 24 h): no se reintenta igual. */
const PENDING_MAX_MS = 23 * 3_600_000;

/**
 * Prende, cambia o apaga el resumen. Pasar de diario a semanal (o al revés) sigue desde lo último que se mandó de
 * cada workspace, sin repetir ni saltear. Prenderlo después de tenerlo apagado arranca de nuevo: el primero mira un
 * día o una semana atrás, no todo lo que pasó mientras estuvo apagado.
 */
export async function setUpdatesEmail(
  userId: string,
  frequency: UpdatesEmailFrequency,
  timeZone = '',
  now = new Date(),
  channels: { inbox?: boolean; email?: boolean } = {},
): Promise<void> {
  const db = getDb();
  const before = await updatesPrefs(userId);
  const after: UpdatesPrefs = { frequency, inbox: channels.inbox ?? before.inbox, email: channels.email ?? before.email };
  await db
    .prepare(
      `INSERT INTO track_updates_email_prefs (user_id, frequency, time_zone, sent_day, updated_at, inbox, email) VALUES (?, ?, ?, NULL, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         frequency = excluded.frequency, updated_at = excluded.updated_at, inbox = excluded.inbox, email = excluded.email,
         time_zone = CASE WHEN excluded.time_zone <> '' THEN excluded.time_zone ELSE track_updates_email_prefs.time_zone END`,
    )
    .run(userId, frequency, cleanTimeZone(timeZone), now.toISOString(), after.inbox ? 1 : 0, after.email ? 1 : 0);
  if (!prefsOn(before) && prefsOn(after)) {
    const floor = new Date(now.getTime() - lookbackMs(frequency)).toISOString();
    // Un pendiente reciente se respeta (puede haber salido: su reintento lo frena la clave); uno viejo, no.
    await db
      .prepare(
        `UPDATE track_updates_email_windows SET last_sent_at = MAX(last_sent_at, ?), pending_until = NULL, pending_at = NULL, sending_at = NULL
         WHERE user_id = ? AND (pending_until IS NULL OR pending_at < ?)`,
      )
      .run(floor, userId, new Date(now.getTime() - PENDING_MAX_MS).toISOString());
  }
}

/**
 * La baja del email (el link firmado): apaga solo el email. Si el aviso en la bandeja sigue prendido, el resumen
 * sigue llegando ahí.
 */
export async function unsubscribeUpdatesEmail(userId: string, now = new Date()): Promise<void> {
  const p = await updatesPrefs(userId);
  await setUpdatesEmail(userId, p.inbox ? p.frequency : 'off', '', now, { email: false });
}

function weekdayIn(timeZone: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', weekday: 'short' }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(now);
  }
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** El lunes de la semana de `day` (YYYY-MM-DD), sabiendo qué día de la semana es. */
function mondayOf(day: string, weekday: string): string {
  const back = Math.max(0, WEEKDAYS.indexOf(weekday));
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
}

/**
 * El día local en que le toca (entre las 8 y las 11), o null si no es la hora o ya salió hoy. Semanal: los lunes; si
 * el del lunes no salió (un corte, o no llegó a mandarse a todos), la mañana siguiente, salvo que ya hubiera salido
 * esta semana o que lo haya prendido o cambiado esta semana (el primero espera al lunes).
 */
export function updatesEmailDue(
  frequency: UpdatesEmailFrequency,
  timeZone: string,
  sentDay: string | null,
  now: Date,
  changedAt: string | null = null,
): string | null {
  if (frequency === 'off') return null;
  const tz = timeZone || 'UTC';
  const hour = localHourIn(tz, now);
  if (hour < UPDATES_EMAIL_FIRST_HOUR || hour > UPDATES_EMAIL_LAST_HOUR) return null;
  const day = localDayIn(tz, now);
  if (sentDay === day) return null;
  if (frequency === 'weekly') {
    const weekday = weekdayIn(tz, now);
    if (weekday !== 'Mon') {
      const monday = mondayOf(day, weekday);
      const changed = changedAt ? localDayIn(tz, new Date(instant(changedAt))) : day;
      if (!sentDay || sentDay >= monday || changed >= monday) return null;
    }
  }
  return day;
}

/** Texto corto de un update: sin markdown pesado, 240 caracteres. */
export function updateExcerpt(body: string): string {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*+\s]+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 240 ? `${text.slice(0, 239).trimEnd()}…` : text;
}

/**
 * Lo que la persona puede ver ahora, como lo arma la sesión: el alcance de Track de su workspace activo, o null si
 * no puede abrir Track (dos pasos que no tiene, la app apagada para ella, invitada).
 */
export async function trackScopeOf(user: UserRow): Promise<WorkspaceScope | null> {
  const { owner, team, workspace, role, apps } = await resolveWorkspace(user);
  if (owner.id !== user.id && workspace?.require_mfa && !mfaEnabled(user)) return null;
  if (role === 'guest') return null;
  const blockedApps = await blockedAppsFor({ ownerId: owner.id, personId: user.id, role, email: user.email });
  if (!userCanUseApp({ role, apps, blockedApps }, 'track')) return null;
  return { teamId: team?.id ?? null, ownerId: owner.id };
}

function instant(at: string): number {
  const t = Date.parse(/[T]/.test(at) ? at : `${at.replace(' ', 'T')}Z`);
  return Number.isFinite(t) ? t : 0;
}

/** Quién escribió el update: el autor importado (de Linear) o la persona. */
function authorOf(i: PulseItem): string {
  return importedAuthor(i.meta)?.name || i.user_name || i.user_email;
}

/** Tope de updates que se leen para un email (de a páginas): con más, el email dice cuántos quedaron afuera. */
const UPDATES_EMAIL_SCAN = 1000;

/** Clave del workspace para la ventana de lo mandado. */
export function workspaceKey(scope: WorkspaceScope): string {
  return `${scope.teamId ?? ''}:${scope.ownerId}`;
}

/**
 * Projects de `planIds` vinculados a un team que la persona no ve (privado o, para un invitado, fuera de los
 * suyos): sus updates no van por email, aunque el feed los muestre.
 */
async function plansWithHiddenTeams(planIds: string[], userId: string): Promise<Set<string>> {
  if (!planIds.length) return new Set();
  const v = trackVisibleSql('p', userId);
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT pt.plan_id FROM track_plan_teams pt JOIN track_projects p ON p.id = pt.project_id
       WHERE pt.plan_id IN (${planIds.map(() => '?').join(', ')}) AND NOT (${v.sql})`,
    )
    .all(...planIds, ...v.args)) as Array<{ plan_id: string }>;
  return new Set(rows.map((r) => r.plan_id));
}

/**
 * Los updates "para mí" del workspace `scope` entre `since` (excluido) y `until` (incluido), con el acceso de hoy.
 * Sin los propios (ya los conoce; los importados de Linear no son de quien los importó) y sin los de projects
 * vinculados a un team que la persona no ve.
 */
export async function updatesFor(userId: string, scope: WorkspaceScope, since: string, until: string): Promise<{ items: PulseItem[]; more: number }> {
  // Las fechas se comparan como instantes (ISO o "YYYY-MM-DD HH:MM:SS" de SQLite); la base filtra desde el día.
  const from = instant(since);
  const to = instant(until);
  const sinceDay = new Date(from).toISOString().slice(0, 10);
  const fresh: PulseItem[] = [];
  const seen = new Set<string>();
  let before: string | null = null;
  for (let read = 0; read < UPDATES_EMAIL_SCAN; ) {
    const page: { items: PulseItem[]; nextBefore: string | null } = await runAsTrackViewer(
      userId,
      () => listPulse(scope, userId, { tab: 'for_me', limit: 100, before, sinceDay }),
      'app',
    );
    read += page.items.length;
    for (const i of page.items) {
      const key = `${i.kind}:${i.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const at = instant(i.created_at);
      const own = i.user_id === userId && !importedAuthor(i.meta);
      if (at > from && at <= to && !own) fresh.push(i);
    }
    // Un cursor que no avanza (una fecha que no se puede leer como cursor) no vuelve a leer lo mismo.
    if (!page.nextBefore || page.nextBefore === before) break;
    before = page.nextBefore;
  }
  const hidden = await plansWithHiddenTeams([...new Set(fresh.filter((i) => i.kind === 'project').map((i) => i.parent_id))], userId);
  const visible = fresh.filter((i) => i.kind !== 'project' || !hidden.has(i.parent_id));
  return { items: visible.slice(0, UPDATES_EMAIL_MAX), more: Math.max(0, visible.length - UPDATES_EMAIL_MAX) };
}

/** El email (texto y HTML). Todo lo que viene de la base sale escapado en el HTML. */
export function buildUpdatesEmail(
  items: PulseItem[],
  more: number,
  frequency: Exclude<UpdatesEmailFrequency, 'off'>,
  locale: Locale,
  unsubscribeUrl?: string | null,
): { subject: string; text: string; html: string } {
  const t = createTranslator({ locale, messages: MESSAGES[locale] as never, namespace: 'updatesEmail' as never }) as unknown as (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
  const base = siteUrl();
  const hrefOf = (i: PulseItem) =>
    i.kind === 'project' ? `${base}/${locale}/app/track/projects/${i.parent_id}?tab=updates` : `${base}/${locale}/app/track/initiatives/${i.parent_id}`;
  const textParts: string[] = [t(frequency === 'daily' ? 'introDaily' : 'introWeekly', { n: items.length + more })];
  const htmlParts: string[] = [escapeHtml(textParts[0])];
  for (const i of items) {
    const health = t(`health.${i.health}`);
    const who = authorOf(i);
    const excerpt = updateExcerpt(i.body);
    const href = hrefOf(i);
    textParts.push(`${i.parent_name} · ${health} · ${who}${excerpt ? `\n${excerpt}` : ''}\n${href}`);
    htmlParts.push(
      `<strong><a href="${escapeHtml(href)}">${escapeHtml(i.parent_name)}</a></strong> · ${escapeHtml(health)} · ${escapeHtml(who)}` +
        (excerpt ? `<br />${escapeHtml(excerpt)}` : ''),
    );
  }
  const all = `${base}/${locale}/app/track/updates`;
  const tail = more > 0 ? t('more', { n: more }) : t('openAll');
  textParts.push(`${tail}: ${all}`);
  htmlParts.push(`<a href="${escapeHtml(all)}">${escapeHtml(tail)}</a>`);
  const footer = t(frequency === 'daily' ? 'footerDaily' : 'footerWeekly');
  const unsub = unsubscribeUrl ? t('unsubscribe') : '';
  return {
    subject: t(frequency === 'daily' ? 'subjectDaily' : 'subjectWeekly', { n: items.length + more }),
    text: `${textParts.join('\n\n')}\n\n${footer}${unsub ? `\n${unsub}: ${unsubscribeUrl}` : ''}`,
    html: renderBrandedHtml({
      heading: t('heading'),
      paragraphs: htmlParts,
      eyebrow: 'zerosoft · track',
      note: `${escapeHtml(footer)}${unsub ? ` <a href="${escapeHtml(unsubscribeUrl!)}">${escapeHtml(unsub)}</a>` : ''}`,
    }),
  };
}

/** Cuántos nombres de projects o iniciativas lleva el aviso de la bandeja (el resto, "y N más"). */
const PULSE_NOTICE_NAMES = 3;

/**
 * El source_id del aviso de la bandeja: el workspace y hasta dónde llega la ventana (uno por ventana). Lo lee
 * lib/notification-access (pulseOwnerOf) para no mostrarlo a quien ya no tiene Track en ese workspace.
 */
export function pulseNoticeSource(key: string, until: string): string {
  return `${key}@${until}`;
}

/**
 * El resumen como aviso en la bandeja de Track (el Pulse de Linear llega así): cuántos updates nuevos hay y de qué
 * projects o iniciativas, y abre Track › Updates. Uno por ventana: si el email falla y se reintenta, el aviso no se
 * repite. El título se escribe en el idioma de quien lo recibe.
 */
async function postPulseNotice(o: {
  userId: string;
  scope: WorkspaceScope;
  key: string;
  until: string;
  items: PulseItem[];
  more: number;
  frequency: Exclude<UpdatesEmailFrequency, 'off'>;
}): Promise<void> {
  const sourceId = pulseNoticeSource(o.key, o.until);
  const exists = await getDb()
    .prepare("SELECT 1 FROM notifications WHERE user_id = ? AND source_type = 'track_pulse' AND source_id = ?")
    .get(o.userId, sourceId);
  if (exists) return;
  const count = o.items.length + o.more;
  const names = [...new Set(o.items.map((i) => i.parent_name).filter(Boolean))];
  const shown = names.slice(0, PULSE_NOTICE_NAMES).join(', ');
  const rest = names.length - PULSE_NOTICE_NAMES + (o.more > 0 ? 1 : 0);
  const title =
    o.frequency === 'daily'
      ? localized(count === 1 ? 'trackPulseDailyOne' : 'trackPulseDaily', { count })
      : localized(count === 1 ? 'trackPulseWeeklyOne' : 'trackPulseWeekly', { count });
  await createNotification({
    userId: o.userId,
    type: 'track_pulse',
    title,
    body: rest > 0 ? localized('trackPulseBodyMore', { names: shown, count: rest }) : shown,
    href: '/app/track/updates',
    sourceType: 'track_pulse',
    sourceId,
    meta: { kind: 'pulse', frequency: o.frequency, count, ownerId: o.scope.ownerId, teamId: o.scope.teamId },
  });
}

interface Candidate {
  user_id: string;
  frequency: string;
  inbox: number;
  email: number;
  locale: string | null;
  tz: string;
  sent_day: string | null;
  updated_at: string | null;
  /** Tiene un envío pendiente que nadie está mandando (falló o se cortó): se reintenta aunque hoy ya haya salido. */
  stale: number;
}

interface WindowRow {
  last_sent_at: string;
  pending_until: string | null;
  pending_at: string | null;
  sending_at: string | null;
}

/** Un envío que quedó "mandándose" más que esto se cortó (el tick tiene unos minutos): otro lo puede retomar. */
const SENDING_STALE_MS = 15 * 60_000;

/**
 * Las claves de todos los workspaces de la persona (el propio, los equipos propios de antes de 128 y donde es
 * miembro, no invitada), para que cada uno tenga su ventana desde que el resumen está prendido: lo de un workspace
 * al que vuelve después sale desde ahí. No da acceso a nada: el acceso se mira al mandar.
 */
async function workspaceKeysOf(userId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT t.id, t.owner_id, t.keyed_by FROM teams t WHERE t.owner_id = ?
       UNION SELECT t.id, t.owner_id, t.keyed_by FROM teams t JOIN team_members m ON m.team_id = t.id
       WHERE m.user_id = ? AND t.owner_id <> ? AND m.role <> 'guest'`,
    )
    .all(userId, userId, userId)) as Array<Pick<TeamRow, 'id' | 'owner_id' | 'keyed_by'>>;
  const keys = new Set([workspaceKey({ teamId: null, ownerId: userId })]);
  for (const t of rows) keys.add(workspaceKey({ teamId: teamKeyed(t) ? t.id : null, ownerId: t.owner_id }));
  return [...keys];
}

type Delivery = 'sent' | 'empty' | 'busy' | 'failed';

/**
 * Manda la ventana del workspace `key`: desde lo último mandado hasta `until`, o la que quedó pendiente (mismos
 * límites, misma clave de Resend: si el anterior salió y la respuesta se perdió, Resend no lo manda de nuevo). La
 * ventana avanza recién cuando el email salió; si falla o el proceso se corta, queda pendiente y se reintenta. Con
 * `retryOnly`, solo un pendiente.
 */
async function deliverWindow(o: {
  user: UserRow;
  scope: WorkspaceScope;
  key: string;
  frequency: Exclude<UpdatesEmailFrequency, 'off'>;
  inbox: boolean;
  email: boolean;
  locale: Locale;
  now: Date;
  until: string;
  retryOnly: boolean;
}): Promise<Delivery> {
  const db = getDb();
  const { user, key } = o;
  const row = (await db
    .prepare('SELECT last_sent_at, pending_until, pending_at, sending_at FROM track_updates_email_windows WHERE user_id = ? AND workspace_key = ?')
    .get(user.id, key)) as WindowRow | undefined;
  if (!row) return 'empty';
  const nowIso = o.now.toISOString();
  let until: string;
  // Tomar la ventana es un compare-and-set: dos ticks a la vez no la mandan los dos.
  if (row.pending_until && instant(row.pending_at ?? '') > o.now.getTime() - PENDING_MAX_MS) {
    // Un pendiente reciente: se reintenta igual, salvo que otro tick lo esté mandando ahora.
    if (row.sending_at && instant(row.sending_at) > o.now.getTime() - SENDING_STALE_MS) return 'busy';
    const took = await db
      .prepare('UPDATE track_updates_email_windows SET sending_at = ? WHERE user_id = ? AND workspace_key = ? AND pending_until = ? AND sending_at IS ?')
      .run(nowIso, user.id, key, row.pending_until, row.sending_at);
    if (!took.changes) return 'busy';
    until = row.pending_until;
  } else {
    // Sin pendiente, o uno tan viejo que su clave ya venció: una ventana nueva hasta ahora (salvo que otro tick
    // esté mandando ese viejo justo ahora).
    if (o.retryOnly) return 'empty';
    if (instant(o.until) <= instant(row.last_sent_at)) return 'empty';
    const took = await db
      .prepare(
        `UPDATE track_updates_email_windows SET pending_until = ?, pending_at = ?, sending_at = ?
         WHERE user_id = ? AND workspace_key = ? AND last_sent_at = ? AND pending_until IS ? AND (sending_at IS NULL OR sending_at < ?)`,
      )
      .run(o.until, nowIso, nowIso, user.id, key, row.last_sent_at, row.pending_until, new Date(o.now.getTime() - SENDING_STALE_MS).toISOString());
    if (!took.changes) return 'busy';
    until = o.until;
  }
  const since = row.last_sent_at;
  const commit = () =>
    db
      .prepare(
        'UPDATE track_updates_email_windows SET last_sent_at = ?, pending_until = NULL, pending_at = NULL, sending_at = NULL WHERE user_id = ? AND workspace_key = ? AND pending_until = ?',
      )
      .run(until, user.id, key, until);
  // Si algo falla, queda pendiente y libre: el próximo tick la reintenta con la misma clave.
  const release = () =>
    db.prepare('UPDATE track_updates_email_windows SET sending_at = NULL WHERE user_id = ? AND workspace_key = ? AND pending_until = ?').run(user.id, key, until);
  try {
    const { items, more } = await updatesFor(user.id, o.scope, since, until);
    if (!items.length) {
      // Sin nada nuevo no sale; el próximo cuenta desde acá.
      await commit();
      return 'empty';
    }
    // Primero el aviso en la bandeja (uno por ventana); después, si lo pidió, el email.
    if (o.inbox) await postPulseNotice({ userId: user.id, scope: o.scope, key, until, items, more, frequency: o.frequency });
    if (!o.email || !user.email) {
      await commit();
      return o.inbox ? 'sent' : 'empty';
    }
    const links = updatesUnsubscribeLinks(user.id, o.locale, siteUrl());
    const mail = buildUpdatesEmail(items, more, o.frequency, o.locale, links?.pageUrl);
    const res = await sendEmail({
      to: user.email,
      from: appSender(),
      ...mail,
      headers: updatesUnsubscribeHeaders(links),
      // Misma persona, workspace, ventana y contenido: la misma clave (Resend no lo repite tras una respuesta
      // perdida). Si el contenido cambió entre intentos (un update editado, un acceso que se perdió), sale el nuevo.
      idempotencyKey: emailContentKey('track-updates', [user.id, key, since, until], { from: appSender(), to: user.email, ...mail }),
    });
    // Si Resend todavía procesa uno con la misma clave, se mira de nuevo en el próximo tick (con la misma clave
    // contesta lo que pasó).
    if (emailAccepted(res)) {
      await commit();
      return 'sent';
    }
    await release();
    return 'failed';
  } catch (err) {
    await release().catch(() => undefined);
    // Sin datos de la persona en el log: solo que falló.
    // eslint-disable-next-line no-console
    console.error('[track-updates-email] failed', (err as Error)?.name ?? 'error');
    return 'failed';
  }
}

/**
 * Los emails de la mañana (tick horario), como sendDailyBriefEmails: de a páginas, primero quienes hace más que no
 * lo reciben. Cada persona se reclama por día (sent_day, compare-and-set) para que dos ticks a la vez no lo manden
 * dos veces. El email es del workspace activo y cubre desde lo último que se le mandó de ese workspace; lo de sus
 * otros workspaces espera, con su propia ventana, a que vuelva a ellos. La ventana avanza recién cuando el email
 * salió: un envío que falla o se corta queda pendiente y se reintenta en el próximo tick con la misma ventana y la
 * misma clave de Resend (que no lo manda dos veces). Sin updates nuevos no sale nada. Devuelve cuántos resúmenes salieron
 * (por email, en la bandeja o los dos).
 */
export async function sendTrackUpdatesEmails(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const budget = opts.budgetMs ?? 60_000;
  const maxSends = Math.min(Math.max(opts.limit ?? 500, 1), 2000);
  const db = getDb();
  const latest = localDayIn('Pacific/Kiritimati', now);
  const pendingFloor = new Date(now.getTime() - PENDING_MAX_MS).toISOString();
  const sendingFloor = new Date(now.getTime() - SENDING_STALE_MS).toISOString();
  const candidatesAfter = async (afterDay: string, afterId: string) =>
    (await db
      .prepare(
        `SELECT * FROM (
           SELECT p.user_id, p.frequency, p.inbox, p.email, p.sent_day, p.updated_at, u.locale, COALESCE(NULLIF(p.time_zone, ''), NULLIF(u.time_zone, ''), 'UTC') AS tz,
             EXISTS (SELECT 1 FROM track_updates_email_windows w WHERE w.user_id = p.user_id AND w.pending_until IS NOT NULL
               AND w.pending_at >= ? AND (w.sending_at IS NULL OR w.sending_at < ?)) AS stale
           FROM track_updates_email_prefs p JOIN users u ON u.id = p.user_id
           WHERE p.frequency IN ('daily', 'weekly') AND (p.inbox = 1 OR (p.email = 1 AND u.email <> ''))
         ) c
         WHERE (c.sent_day IS NULL OR c.sent_day < ? OR c.stale)
           AND (COALESCE(c.sent_day, ''), c.user_id) > (?, ?)
         ORDER BY COALESCE(c.sent_day, ''), c.user_id LIMIT 500`,
      )
      .all(pendingFloor, sendingFloor, latest, afterDay, afterId)) as Candidate[];
  let sent = 0;
  let attempted = 0;
  let after = { day: '', id: '' };
  // Una persona por tick: la que falló queda con el día tomado y su pendiente, y la página siguiente la vería otra vez.
  const visited = new Set<string>();
  for (let page = await candidatesAfter(after.day, after.id); page.length && attempted < maxSends; page = await candidatesAfter(after.day, after.id)) {
    const last = page[page.length - 1];
    after = { day: last.sent_day ?? '', id: last.user_id };
    for (const c of page) {
      if (Date.now() - started > budget || attempted >= maxSends) break;
      if (visited.has(c.user_id)) continue;
      visited.add(c.user_id);
      const frequency = parseUpdatesFrequency(c.frequency);
      if (!frequency || frequency === 'off') continue;
      let day = updatesEmailDue(frequency, c.tz, c.sent_day, now, c.updated_at);
      if (!day && !c.stale) continue;
      attempted++;
      if (day) {
        const claimed = await db
          .prepare("UPDATE track_updates_email_prefs SET sent_day = ? WHERE user_id = ? AND frequency IN ('daily', 'weekly') AND (sent_day IS NULL OR sent_day <> ?)")
          .run(day, c.user_id, day);
        if (!claimed.changes) {
          if (!c.stale) continue;
          day = null;
        }
      }
      let ok = true;
      try {
        const user = await getUserById(c.user_id);
        if (!user) continue;
        const inbox = c.inbox !== 0;
        const email = c.email !== 0 && Boolean(user.email);
        if (!inbox && !email) continue;
        const scope = await trackScopeOf(user);
        const key = scope ? workspaceKey(scope) : null;
        if (day) {
          // Cada workspace, con su ventana desde que el resumen está prendido (la primera vez, un día o una semana),
          // aunque hoy no pueda abrir Track en el activo.
          const floor = new Date(now.getTime() - lookbackMs(frequency)).toISOString();
          for (const k of new Set([...(key ? [key] : []), ...(await workspaceKeysOf(user.id))])) {
            await db.prepare('INSERT OR IGNORE INTO track_updates_email_windows (user_id, workspace_key, last_sent_at) VALUES (?, ?, ?)').run(user.id, k, floor);
          }
        }
        // Sin acceso hoy: nada (lo pendiente espera a que vuelva a tenerlo).
        if (!scope || !key) continue;
        // Un envío que falla queda pendiente y el día queda tomado: lo reintenta el próximo tick (aunque ya no sea
        // la hora), así un semanal no sale dos veces en la semana.
        const result = await deliverWindow({
          user,
          scope,
          key,
          frequency,
          inbox,
          email,
          locale: c.locale === 'es' || c.locale === 'pt' ? c.locale : 'en',
          now,
          // Un minuto atrás: un update que se está guardando justo ahora va en el próximo, no se pierde.
          until: new Date((opts.now ? now : new Date()).getTime() - 60_000).toISOString(),
          retryOnly: !day,
        });
        if (result === 'sent') sent++;
      } catch (err) {
        ok = false;
        // Sin datos de la persona en el log: solo que falló.
        // eslint-disable-next-line no-console
        console.error('[track-updates-email] failed', (err as Error)?.name ?? 'error');
      } finally {
        // Si falló antes de tomar la ventana, el día vuelve a estar libre: el próximo tick de la mañana lo reintenta.
        if (!ok && day) await db.prepare('UPDATE track_updates_email_prefs SET sent_day = ? WHERE user_id = ? AND sent_day = ?').run(c.sent_day, c.user_id, day);
      }
    }
    if (Date.now() - started > budget) break;
  }
  return sent;
}
