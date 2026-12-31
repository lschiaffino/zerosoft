/**
 * CRM: lista "Nunca registrar" del workspace guardada en crm_email_settings.
 * La regla vive en lib/crm-email-never-log-shared.ts. Server-only.
 */
import { getDb } from './db';
import { NEVER_LOG_MAX } from './crm-email-never-log-shared';

export { isNeverLogged, NEVER_LOG_MAX, neverLogFilter, normalizeNeverLog, parseNeverLogEntry } from './crm-email-never-log-shared';

function parseStored(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** La lista del workspace (vacía si nunca se configuró). */
export async function getNeverLog(userId: string): Promise<string[]> {
  const row = (await getDb()
    .prepare('SELECT never_log FROM crm_email_settings WHERE user_id = ?')
    .get(userId)) as { never_log: string | null } | undefined;
  return parseStored(row?.never_log);
}

/** La lista personal de una persona en un workspace (vacía si nunca la configuró). */
export async function getPersonalNeverLog(workspaceId: string, personId: string): Promise<string[]> {
  const row = (await getDb()
    .prepare('SELECT entries FROM crm_never_log_personal WHERE workspace_id = ? AND person_id = ?')
    .get(workspaceId, personId)) as { entries: string | null } | undefined;
  return parseStored(row?.entries);
}

export async function setPersonalNeverLog(workspaceId: string, personId: string, entries: string[]): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO crm_never_log_personal (workspace_id, person_id, entries, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT (workspace_id, person_id) DO UPDATE SET entries = excluded.entries, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, personId, JSON.stringify(entries.slice(0, NEVER_LOG_MAX)));
}

/**
 * Lo que vale para los emails de una persona (su sync de Gmail u Outlook, su
 * extensión, su dirección BCC): la lista del workspace más la suya, como en
 * HubSpot. La personal no toca los emails de los demás.
 */
export async function getNeverLogFor(workspaceId: string, personId: string): Promise<string[]> {
  const [workspace, personal] = await Promise.all([getNeverLog(workspaceId), getPersonalNeverLog(workspaceId, personId)]);
  return personal.length ? [...new Set([...workspace, ...personal])] : workspace;
}

export async function setNeverLog(userId: string, entries: string[]): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO crm_email_settings (user_id, never_log, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT (user_id) DO UPDATE SET never_log = excluded.never_log, updated_at = excluded.updated_at`,
    )
    .run(userId, JSON.stringify(entries.slice(0, NEVER_LOG_MAX)));
}
