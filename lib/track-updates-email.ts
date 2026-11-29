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
 */
import { createTranslator } from 'next-intl';
import { getDb, getUserById, type UserRow } from './db';
import { appSender, escapeHtml, renderBrandedHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { mfaEnabled } from './account-security';
import { resolveWorkspace } from './teams';
import { userCanUseApp } from './workspace';
import { blockedAppsFor } from './workspace-apps';
import { localDayIn, localHourIn } from './track-recurrence';
import { cleanTimeZone } from './daily-brief';
import { runAsTrackViewer, trackVisibleSql } from './track-access';
import { listPulse, type PulseItem } from './track-pulse';
import { importedAuthor } from './track-planning-core';
import type { WorkspaceScope } from './track-plans';
import { updatesUnsubscribeHeaders, updatesUnsubscribeLinks } from './track-updates-email-unsub';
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

export async function updatesEmailFrequency(userId: string): Promise<UpdatesEmailFrequency> {
  const row = (await getDb().prepare('SELECT frequency FROM track_updates_email_prefs WHERE user_id = ?').get(userId)) as
    | { frequency: string }
    | undefined;
  return parseUpdatesFrequency(row?.frequency) ?? 'off';
}

/**
 * Prende, cambia o apaga el resumen. Cada workspace sigue desde lo último que se le mandó (como mucho, una
 * semana atrás): prenderlo de nuevo, o pasar de diario a semanal, no repite lo que ya salió.
 */
export async function setUpdatesEmail(userId: string, frequency: UpdatesEmailFrequency, timeZone = '', now = new Date()): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO track_updates_email_prefs (user_id, frequency, time_zone, sent_day, updated_at) VALUES (?, ?, ?, NULL, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         frequency = excluded.frequency, updated_at = excluded.updated_at,
         time_zone = CASE WHEN excluded.time_zone <> '' THEN excluded.time_zone ELSE track_updates_email_prefs.time_zone END`,
    )
    .run(userId, frequency, cleanTimeZone(timeZone), now.toISOString());
}

function weekdayIn(timeZone: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', weekday: 'short' }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(now);
  }
}

/** El día local en que le toca (entre las 8 y las 11; semanal, los lunes), o null si no es la hora o ya salió hoy. */
export function updatesEmailDue(frequency: UpdatesEmailFrequency, timeZone: string, sentDay: string | null, now: Date): string | null {
  if (frequency === 'off') return null;
  const tz = timeZone || 'UTC';
  const hour = localHourIn(tz, now);
  if (hour < UPDATES_EMAIL_FIRST_HOUR || hour > UPDATES_EMAIL_LAST_HOUR) return null;
  if (frequency === 'weekly' && weekdayIn(tz, now) !== 'Mon') return null;
  const day = localDayIn(tz, now);
  return sentDay === day ? null : day;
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

interface Candidate {
  user_id: string;
  frequency: string;
  locale: string | null;
  tz: string;
  sent_day: string | null;
}

/**
 * Los emails de la mañana (tick horario), como sendDailyBriefEmails: de a páginas, primero quienes hace más que no
 * lo reciben. Cada persona se reclama por día (sent_day, compare-and-set) para que dos ticks a la vez no lo manden
 * dos veces. El email es del workspace activo y cubre desde lo último que se le mandó de ese workspace: esa ventana
 * se adelanta antes de mandar (si el proceso se corta después de mandar, no se repite) y, si el envío falla, vuelve
 * atrás junto con el día. Sin updates nuevos no sale nada. Devuelve cuántos salieron.
 */
export async function sendTrackUpdatesEmails(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const budget = opts.budgetMs ?? 60_000;
  const maxSends = Math.min(Math.max(opts.limit ?? 500, 1), 2000);
  const db = getDb();
  const latest = localDayIn('Pacific/Kiritimati', now);
  const candidatesAfter = async (afterDay: string, afterId: string) =>
    (await db
      .prepare(
        `SELECT p.user_id, p.frequency, p.sent_day, u.locale, COALESCE(NULLIF(p.time_zone, ''), NULLIF(u.time_zone, ''), 'UTC') AS tz
         FROM track_updates_email_prefs p JOIN users u ON u.id = p.user_id
         WHERE p.frequency IN ('daily', 'weekly') AND u.email <> '' AND (p.sent_day IS NULL OR p.sent_day < ?)
           AND (COALESCE(p.sent_day, ''), p.user_id) > (?, ?)
         ORDER BY COALESCE(p.sent_day, ''), p.user_id LIMIT 500`,
      )
      .all(latest, afterDay, afterId)) as Candidate[];
  let sent = 0;
  let attempted = 0;
  let after = { day: '', id: '' };
  for (let page = await candidatesAfter(after.day, after.id); page.length && attempted < maxSends; page = await candidatesAfter(after.day, after.id)) {
    const last = page[page.length - 1];
    after = { day: last.sent_day ?? '', id: last.user_id };
    for (const c of page) {
      if (Date.now() - started > budget || attempted >= maxSends) break;
      const frequency = parseUpdatesFrequency(c.frequency);
      if (!frequency || frequency === 'off') continue;
      const day = updatesEmailDue(frequency, c.tz, c.sent_day, now);
      if (!day) continue;
      attempted++;
      const claimed = await db
        .prepare("UPDATE track_updates_email_prefs SET sent_day = ? WHERE user_id = ? AND frequency IN ('daily', 'weekly') AND (sent_day IS NULL OR sent_day <> ?)")
        .run(day, c.user_id, day);
      if (!claimed.changes) continue;
      let ok = false;
      // La ventana del workspace se adelanta antes de mandar (si el proceso se corta después de mandar, no se
      // repite); si el envío falla, vuelve a donde estaba.
      let restoreWindow: (() => Promise<unknown>) | null = null;
      try {
        const user = await getUserById(c.user_id);
        const scope = user?.email ? await trackScopeOf(user) : null;
        if (!user?.email || !scope) {
          ok = true;
          continue;
        }
        const key = workspaceKey(scope);
        const prev = (await db.prepare('SELECT last_sent_at FROM track_updates_email_windows WHERE user_id = ? AND workspace_key = ?').get(c.user_id, key)) as
          | { last_sent_at: string }
          | undefined;
        // Desde lo último que se le mandó de este workspace (sin tope: lo de un workspace al que vuelve después de
        // semanas también sale; el email muestra 20 y dice cuántos más); la primera vez, el último día o la última
        // semana. El fin se toma justo antes de leer (lo que llegue después va en el próximo).
        const window = (frequency === 'daily' ? 1 : 7) * 86_400_000;
        const since = prev ? prev.last_sent_at : new Date(now.getTime() - window).toISOString();
        const until = (opts.now ? now : new Date()).toISOString();
        const moved = await db
          .prepare(
            prev
              ? 'UPDATE track_updates_email_windows SET last_sent_at = ? WHERE user_id = ? AND workspace_key = ? AND last_sent_at = ?'
              : 'INSERT OR IGNORE INTO track_updates_email_windows (last_sent_at, user_id, workspace_key) VALUES (?, ?, ?)',
          )
          .run(...(prev ? [until, c.user_id, key, prev.last_sent_at] : [until, c.user_id, key]));
        // Otro tick ya tomó esta ventana: no se manda dos veces.
        if (!moved.changes) {
          ok = true;
          continue;
        }
        restoreWindow = () =>
          prev
            ? db.prepare('UPDATE track_updates_email_windows SET last_sent_at = ? WHERE user_id = ? AND workspace_key = ? AND last_sent_at = ?').run(prev.last_sent_at, c.user_id, key, until)
            : db.prepare('DELETE FROM track_updates_email_windows WHERE user_id = ? AND workspace_key = ? AND last_sent_at = ?').run(c.user_id, key, until);
        const { items, more } = await updatesFor(c.user_id, scope, since, until);
        if (!items.length) {
          // Sin nada nuevo no sale; el próximo cuenta desde acá.
          ok = true;
          continue;
        }
        const locale: Locale = c.locale === 'es' || c.locale === 'pt' ? c.locale : 'en';
        const links = updatesUnsubscribeLinks(c.user_id, locale, siteUrl());
        const res = await sendEmail({
          to: user.email,
          from: appSender(),
          ...buildUpdatesEmail(items, more, frequency, locale, links?.pageUrl),
          headers: updatesUnsubscribeHeaders(links),
          // Un reintento tras una respuesta perdida no lo manda dos veces (misma persona, workspace y ventana).
          idempotencyKey: `track-updates/${c.user_id}/${key}/${since}`,
        });
        ok = res.ok;
        if (res.ok) sent++;
      } catch (err) {
        // Sin datos de la persona en el log: solo que falló.
        // eslint-disable-next-line no-console
        console.error('[track-updates-email] failed', (err as Error)?.name ?? 'error');
      } finally {
        if (!ok) {
          await db.prepare('UPDATE track_updates_email_prefs SET sent_day = ? WHERE user_id = ? AND sent_day = ?').run(c.sent_day, c.user_id, day);
          await restoreWindow?.();
        }
      }
    }
    if (Date.now() - started > budget) break;
  }
  return sent;
}
