/**
 * Inbox y Lines: ¿el archivado se sincroniza con WhatsApp? Antes nadie lo miraba: si la línea perdía su clave de
 * app-state (pasa en silencio, por ejemplo después de volver a vincular) o la colección `regular_low` no se podía leer,
 * los archivados del teléfono dejaban de llegar sin ningún aviso.
 *
 * Qué se mira, una vez por hora (cron tick), solo en las líneas con un proveedor que sincroniza el archivado
 * (Evolution y la instancia administrada; el falso en tests):
 * 1. Una lectura barata del gateway (POST /chat/appState, parche 0010 de infra/evolution): si la línea tiene su clave
 *    y si alguna vez leyó `regular_low`. Es la señal fuerte: no depende de que la persona archive en el teléfono, así
 *    que no hay falsos avisos para quien nunca archiva. No manda nada a WhatsApp.
 * 2. Los archivados de acá que siguen fallando (wa_archive_push con varios intentos en las últimas 24 h).
 * 3. Solo si el gateway no informa (1), un indicio blando: la línea conectada y con mensajes en vivo, vinculada hace
 *    más de QUIET_DAYS, y ningún aviso de archivado del teléfono en ese tiempo.
 *
 * Por qué no se compara chat por chat (y se repara la diferencia): Evolution no guarda el archivado de cada chat
 * (`/chat/findChats` no lo trae; su tabla Chat no tiene la columna), así que no hay una lectura del estado de cada
 * chat contra la cual comparar. Releer la colección desde cero (/chat/syncChatState, parche 0003) manda el estado de
 * todos los chats, pero borra el estado guardado y, si falla, deja la línea sin archivado hasta volver a vincularla:
 * solo a mano. Lo que sí se repara solo es lo que llegó antes que el chat (lib/wa-archive-pending.ts).
 *
 * El resultado queda en `archive_health` y se escribe solo cuando cambia. La bandeja lo muestra con el mismo aviso
 * que archive_sync_error.
 *
 * Server-only. Sin datos de chats ni números en los logs.
 */
import { getDb } from './db';
import type { ArchiveHealthProbe, GroupsProvider } from './groups-provider';
import type { ArchiveApp } from './wa-archive-sync';

export type ArchiveHealth = '' | 'missing_key' | 'sync_failed' | 'push_failing' | 'no_events';
export const ARCHIVE_HEALTH_CODES: readonly ArchiveHealth[] = ['missing_key', 'sync_failed', 'push_failing', 'no_events'];

/** last_archive_event_at se mueve como mucho una vez por hora. */
export const EVENT_BEAT_MS = 60 * 60_000;
/** Indicio blando: tantos días sin avisos de archivado del teléfono con la línea activa. */
export const QUIET_DAYS = 7;
/** Recién vinculada, la primera lectura de `regular_low` puede no haber terminado. */
export const LINK_GRACE_MS = 60 * 60_000;
/** Mensajes en vivo en este tiempo: la línea está activa. */
export const ACTIVE_MS = 24 * 60 * 60_000;
/** Archivados de acá con varios intentos fallidos en 24 h que hacen falta para avisar. */
export const PUSH_FAIL_CHATS = 3;

/** Motivos de wa_archive_push que no son fallas (no había que mandar nada, o ya se avisa por archive_sync_error). */
const NOT_FAILURES = ['', 'no_reference', 'gone', 'superseded', 'unsupported', 'superseded_by_phone', 'by_send', 'not_connected', 'app_state_unavailable'];

const table = (app: ArchiveApp) => (app === 'inbox' ? 'inbox_accounts' : 'groups_numbers');

function ms(at: string | null | undefined): number {
  if (!at) return NaN;
  const s = String(at);
  return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? `${s.replace(' ', 'T')}Z` : s);
}

/** Lo que dice la lectura del gateway (null: no se puede juzgar; '': bien). Puro. */
export function probeVerdict(probe: ArchiveHealthProbe | null, linkedAt: string | null | undefined, now: number): ArchiveHealth | null {
  if (!probe || probe.connection !== 'open') return null;
  if (!probe.hasKeyId || !probe.hasKey) return 'missing_key';
  if (probe.regularLow === null) {
    const linked = ms(linkedAt);
    return Number.isFinite(linked) && now - linked < LINK_GRACE_MS ? null : 'sync_failed';
  }
  return '';
}

export interface HealthInput {
  /** probeVerdict (null: el gateway no informó). */
  verdict: ArchiveHealth | null;
  pushFailures: number;
  lastEventAt: string | null | undefined;
  lastInboundAt: string | null | undefined;
  linkedAt: string | null | undefined;
  now: number;
}

/** El estado a guardar. Puro. */
export function decideHealth(i: HealthInput): ArchiveHealth {
  if (i.verdict) return i.verdict;
  if (i.pushFailures >= PUSH_FAIL_CHATS) return 'push_failing';
  if (i.verdict === '') return '';
  const quietMs = QUIET_DAYS * 86_400_000;
  const linked = ms(i.linkedAt);
  const inbound = ms(i.lastInboundAt);
  const event = ms(i.lastEventAt);
  const active = Number.isFinite(inbound) && i.now - inbound < ACTIVE_MS;
  const oldLink = Number.isFinite(linked) && i.now - linked > quietMs;
  const quiet = !Number.isFinite(event) || i.now - event > quietMs;
  return active && oldLink && quiet ? 'no_events' : '';
}

/**
 * Después de una tanda en vivo con avisos de archivado: mueve last_archive_event_at (como mucho una vez por hora) y
 * levanta el indicio 'no_events' si estaba. Una sola escritura y solo si hace falta. Nunca lanza.
 */
export async function noteArchiveEvents(
  app: ArchiveApp,
  row: { id: string; last_archive_event_at?: string | null; archive_health?: string | null },
  now = Date.now(),
): Promise<void> {
  try {
    const last = ms(row.last_archive_event_at);
    const beat = !Number.isFinite(last) || now - last >= EVENT_BEAT_MS || now < last;
    const quietFlag = row.archive_health === 'no_events';
    if (!beat && !quietFlag) return;
    const at = new Date(now).toISOString();
    await getDb()
      .prepare(
        `UPDATE ${table(app)} SET last_archive_event_at = CASE WHEN ? THEN ? ELSE last_archive_event_at END,
           archive_health = CASE WHEN archive_health = 'no_events' THEN '' ELSE archive_health END
         WHERE id = ? AND (last_archive_event_at IS NULL OR last_archive_event_at < ? OR archive_health = 'no_events')`,
      )
      .run(beat ? 1 : 0, at, row.id, new Date(now - EVENT_BEAT_MS).toISOString());
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[wa-archive-health] note failed', app, (err as Error)?.name ?? 'error');
  }
}

/**
 * Chats de la línea con archivados de acá que fallaron varias veces en las últimas 24 h, y después de la última
 * vinculación: lo que falló antes de volver a escanear el QR ya no dice nada de la línea nueva.
 */
export async function pushFailureCount(app: ArchiveApp, accountId: string, now = Date.now(), linkedAt?: string | null): Promise<number> {
  const linked = ms(linkedAt);
  const since = new Date(Math.max(now - 86_400_000, Number.isFinite(linked) ? linked : 0)).toISOString();
  const marks = NOT_FAILURES.map(() => '?').join(', ');
  const join = app === 'inbox' ? 'JOIN inbox_threads c ON c.id = p.chat_id AND c.account_id = ?' : 'JOIN groups_chats c ON c.id = p.chat_id AND c.number_id = ?';
  const r = (await getDb()
    .prepare(`SELECT COUNT(*) AS n FROM wa_archive_push p ${join} WHERE p.app = ? AND p.attempts >= 2 AND p.requested_at > ? AND p.last_error NOT IN (${marks})`)
    .get(accountId, app, since, ...NOT_FAILURES)) as { n: number } | undefined;
  return Number(r?.n ?? 0);
}

interface LineRow {
  id: string;
  provider: string;
  archive_health: string;
  last_archive_event_at: string | null;
  wa_last_inbound_at: string | null;
  linked: string | null;
}

/** El proveedor de una línea (null si no se puede armar). Se puede cambiar en tests. */
export type ProviderResolver = (app: ArchiveApp, id: string) => Promise<Pick<GroupsProvider, 'archiveHealth'> | null>;

async function defaultProvider(app: ArchiveApp, id: string): Promise<Pick<GroupsProvider, 'archiveHealth'> | null> {
  try {
    if (app === 'inbox') {
      const { getAccountById } = await import('./inbox/core');
      const { waProviderFor } = await import('./inbox/whatsapp');
      const account = await getAccountById(id);
      return account && account.status === 'connected' ? waProviderFor(account) : null;
    }
    const { getNumberRowById, providerFor } = await import('./groups');
    const row = await getNumberRowById(id);
    return row && row.status === 'connected' ? providerFor(row) : null;
  } catch {
    return null;
  }
}

/**
 * Cron de cada hora: mira cada línea conectada que sincroniza el archivado (todas, por páginas, hasta `deadline`) y
 * guarda lo que vio si cambió (compare-and-set sobre el valor leído: dos corridas a la vez no se pisan).
 */
export async function runArchiveHealth(
  opts: { now?: number; deadline?: number; limit?: number; provider?: ProviderResolver } = {},
): Promise<{ checked: number; flagged: number; cleared: number }> {
  const now = opts.now ?? Date.now();
  const resolve = opts.provider ?? defaultProvider;
  const out = { checked: 0, flagged: 0, cleared: 0 };
  const db = getDb();
  const limit = opts.limit ?? 200;
  const sources: Array<[ArchiveApp, string]> = [
    [
      'inbox',
      `SELECT id, provider, archive_health, last_archive_event_at, wa_last_inbound_at, linked_at AS linked FROM inbox_accounts
        WHERE kind = 'whatsapp' AND status = 'connected' AND provider IN ('managed', 'fake') AND id > ? ORDER BY id LIMIT ?`,
    ],
    [
      'lines',
      `SELECT id, provider, archive_health, last_archive_event_at, wa_last_inbound_at, COALESCE(status_since, created_at) AS linked FROM groups_numbers
        WHERE status = 'connected' AND provider IN ('managed', 'evolution', 'fake') AND id > ? ORDER BY id LIMIT ?`,
    ],
  ];
  // Todas las líneas, de a `limit` por id (keyset): con un LIMIT suelto y sin orden, las que quedaban fuera de las
  // primeras `limit` no se miraban nunca.
  for (const [app, sql] of sources) {
    for (let after = '', more = true; more; ) {
      const rows = (await db.prepare(sql).all(after, limit)) as LineRow[];
      more = rows.length === limit;
      if (rows.length) after = rows[rows.length - 1].id;
      for (const row of rows) {
        if (opts.deadline && Date.now() > opts.deadline) return out;
        let verdict: ArchiveHealth | null = null;
        try {
          const provider = await resolve(app, row.id);
          const probe = provider?.archiveHealth ? await provider.archiveHealth() : null;
          verdict = probeVerdict(probe, row.linked, now);
        } catch {
          verdict = null; // El gateway no respondió: esta hora no se juzga por eso.
        }
        const next = decideHealth({
          verdict,
          // Solo Inbox tiene la hora real de la última vinculación (linked_at); en Lines `linked` es status_since, que se mueve
          // con cada reconexión (y volver a vincular ya borra la marca: clearArchiveSyncError).
          pushFailures: await pushFailureCount(app, row.id, now, app === 'inbox' ? row.linked : null).catch(() => 0),
          lastEventAt: row.last_archive_event_at,
          lastInboundAt: row.wa_last_inbound_at,
          linkedAt: row.linked,
          now,
        });
        out.checked++;
        const prev = row.archive_health ?? '';
        if (next === prev) continue;
        const res = await db.prepare(`UPDATE ${table(app)} SET archive_health = ? WHERE id = ? AND archive_health = ?`).run(next, row.id, prev);
        if (res.changes !== 1) continue;
        if (next) out.flagged++;
        else out.cleared++;
        // eslint-disable-next-line no-console
        console.info('[wa-archive-health]', JSON.stringify({ app, from: prev || 'ok', to: next || 'ok' }));
      }
    }
  }
  return out;
}
