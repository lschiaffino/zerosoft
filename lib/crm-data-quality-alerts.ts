/**
 * CRM › Calidad de datos: aviso cuando aparecen problemas nuevos (como las
 * notificaciones de calidad de datos de HubSpot). Server-only.
 *
 * Quien lo pide es un admin del workspace (se prende en CRM › Calidad de datos
 * o en Ajustes del CRM › Avisos, evento `dataQuality`, apagado por defecto).
 * El cron de cada hora cuenta los problemas del workspace por tipo (los de la
 * pestaña Registros más los grupos de contactos y empresas duplicados) y los
 * compara con la última cuenta guardada en crm_dq_snapshots: si algún tipo
 * creció, cada admin suscrito recibe un aviso con cuántos hay de más y de qué
 * tipo, con el link a la página filtrada. La primera cuenta (o una de hace más
 * de dos días, de cuando nadie lo tenía prendido) solo guarda la base.
 *
 * checked_at reclama la corrida (compare-and-set): dos crons a la vez no
 * avisan dos veces. Un aviso sin leer del workspace no se repite.
 */
import { getDb, type Db } from './db';
import { DQ_KINDS, formattingIssues, type DqKind } from './crm-data-quality';
import { findDuplicateContacts } from './crm-contact-email';
import { findDuplicateCompanies } from './crm-company-merge';
import { createCrmNotification } from './crm-notify-prefs';
import { mergeCrmNotifyPrefs, defaultCrmNotifyPrefs } from './crm-notify-prefs-shared';
import { localized, recipientLocale } from './notification-copy';
import { personCanUseApp } from './workspace-apps';
import en from '@/messages/en/crm.json';
import es from '@/messages/es/crm.json';
import pt from '@/messages/pt/crm.json';

/** Lo que se cuenta: los tipos de problema de los registros y los duplicados. */
export const DQ_ALERT_KINDS = [...DQ_KINDS, 'dup_contacts', 'dup_companies'] as const;
export type DqAlertKind = (typeof DQ_ALERT_KINDS)[number];
export type DqCounts = Partial<Record<DqAlertKind, number>>;

/** Entre corridas por workspace (el cron es de cada hora). */
export const DQ_ALERT_EVERY_MS = 55 * 60_000;
/** Una cuenta más vieja que esto es de cuando nadie lo tenía prendido: se toma como base nueva. */
export const DQ_ALERT_STALE_MS = 2 * 86_400_000;
/** Workspaces por corrida. */
const MAX_WORKSPACES = 50;

/** Lo guardado, solo con tipos conocidos y números enteros ≥ 0. */
export function parseCounts(raw: string | null | undefined): DqCounts {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
  const out: DqCounts = {};
  if (!data || typeof data !== 'object') return out;
  for (const k of DQ_ALERT_KINDS) {
    const v = (data as Record<string, unknown>)[k];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) out[k] = v;
  }
  return out;
}

/** Cuántos hay de más por tipo (solo los que crecieron), en el orden de DQ_ALERT_KINDS. */
export function grownKinds(prev: DqCounts, next: DqCounts): Array<{ kind: DqAlertKind; added: number; total: number }> {
  const out: Array<{ kind: DqAlertKind; added: number; total: number }> = [];
  for (const k of DQ_ALERT_KINDS) {
    const added = (next[k] ?? 0) - (prev[k] ?? 0);
    if (added > 0) out.push({ kind: k, added, total: next[k] ?? 0 });
  }
  return out;
}

/** Adónde lleva el aviso: el tipo que más creció (los duplicados tienen su página). */
export function alertHref(grown: Array<{ kind: DqAlertKind; added: number }>): string {
  const top = [...grown].sort((a, b) => b.added - a.added)[0];
  if (!top) return '/app/crm/data-quality';
  if (top.kind === 'dup_contacts') return '/app/crm/contacts/duplicates';
  if (top.kind === 'dup_companies') return '/app/crm/companies/duplicates';
  return `/app/crm/data-quality?kind=${top.kind}`;
}

/** La cuenta de hoy del workspace. */
export async function countIssues(workspaceId: string, db: Db = getDb(), now: Date = new Date()): Promise<DqCounts> {
  const [issues, dupContacts, dupCompanies] = await Promise.all([
    formattingIssues(workspaceId, db, now),
    findDuplicateContacts(workspaceId, {}, db),
    findDuplicateCompanies(workspaceId),
  ]);
  const out: DqCounts = {};
  for (const i of issues) out[i.kind] = (out[i.kind] ?? 0) + 1;
  if (dupContacts.length) out.dup_contacts = dupContacts.length;
  if (dupCompanies.length) out.dup_companies = dupCompanies.length;
  return out;
}

const MESSAGES = { en, es, pt } as const;

/** "Email en mayúsculas: 2 · Contactos duplicados: 1", en el idioma de quien lo recibe. */
export function alertBody(grown: Array<{ kind: DqAlertKind; added: number }>, locale: 'en' | 'es' | 'pt'): string {
  const dq = MESSAGES[locale].dataQuality;
  const name = (k: DqAlertKind) => (k === 'dup_contacts' ? dq.cards.dupContacts : k === 'dup_companies' ? dq.cards.dupCompanies : dq.kind[k as DqKind]);
  return grown.map((g) => `${name(g.kind)}: +${g.added.toLocaleString(locale)}`).join(' · ');
}

/** Personas con el aviso prendido (bandeja o email), por id. */
async function subscribers(db: Db): Promise<string[]> {
  const rows = (await db.prepare("SELECT user_id, prefs FROM crm_notify_prefs WHERE prefs LIKE '%dataQuality%'").all()) as Array<{ user_id: string; prefs: string }>;
  const out: string[] = [];
  for (const r of rows) {
    let saved: unknown = {};
    try {
      saved = JSON.parse(r.prefs);
    } catch {
      continue;
    }
    const p = mergeCrmNotifyPrefs(defaultCrmNotifyPrefs(), saved).dataQuality;
    if (p.inbox || p.email) out.push(r.user_id);
  }
  return out;
}

/** Workspaces (id del owner) donde la persona es owner o admin. */
async function adminWorkspaces(personId: string, db: Db): Promise<string[]> {
  const rows = (await db
    .prepare(
      `SELECT t.owner_id AS ws FROM teams t WHERE t.owner_id = ?
       UNION SELECT t.owner_id AS ws FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? AND m.role IN ('owner', 'admin')`,
    )
    .all(personId, personId)) as Array<{ ws: string }>;
  const out = new Set(rows.map((r) => r.ws));
  // Sin equipo, la persona es el workspace.
  out.add(personId);
  return [...out];
}

export interface DqAlertRun {
  workspaces: number;
  baselines: number;
  notified: number;
}

/** El cron de cada hora: cuenta, compara y avisa. Nunca lanza por un workspace. */
export async function runDataQualityAlerts(now: Date = new Date(), db: Db = getDb()): Promise<DqAlertRun> {
  const run: DqAlertRun = { workspaces: 0, baselines: 0, notified: 0 };
  const byWorkspace = new Map<string, string[]>();
  for (const personId of await subscribers(db)) {
    for (const ws of await adminWorkspaces(personId, db)) byWorkspace.set(ws, [...(byWorkspace.get(ws) ?? []), personId]);
  }
  if (!byWorkspace.size) return run;

  const nowIso = now.toISOString();
  const ids = [...byWorkspace.keys()];
  const snaps = new Map<string, { counts: string; checked_at: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const rows = (await db
      .prepare(`SELECT workspace_id, counts, checked_at FROM crm_dq_snapshots WHERE workspace_id IN (${part.map(() => '?').join(',')})`)
      .all(...part)) as Array<{ workspace_id: string; counts: string; checked_at: string }>;
    for (const r of rows) snaps.set(r.workspace_id, r);
  }
  // Los que nunca se contaron primero, después los de la cuenta más vieja.
  const due = ids
    .filter((ws) => {
      const s = snaps.get(ws);
      return !s || now.getTime() - Date.parse(s.checked_at) >= DQ_ALERT_EVERY_MS;
    })
    .sort((a, b) => (snaps.get(a)?.checked_at ?? '').localeCompare(snaps.get(b)?.checked_at ?? ''))
    .slice(0, MAX_WORKSPACES);

  for (const ws of due) {
    try {
      // Solo quienes hoy son admins con el CRM en ese workspace.
      const admins: string[] = [];
      for (const personId of byWorkspace.get(ws) ?? []) {
        const access = await personCanUseApp(ws, personId, 'crm', db).catch(() => null);
        if (access && (access.role === 'owner' || access.role === 'admin')) admins.push(personId);
      }
      if (!admins.length) continue;

      const snap = snaps.get(ws);
      if (!snap) {
        // La cuenta antes de guardar: una base vacía por un error haría pasar todo por nuevo.
        const base = await countIssues(ws, db, now);
        const claimed = await db
          .prepare('INSERT INTO crm_dq_snapshots (workspace_id, counts, checked_at) VALUES (?, ?, ?) ON CONFLICT(workspace_id) DO NOTHING')
          .run(ws, JSON.stringify(base), nowIso);
        if (!claimed.changes) continue;
        run.workspaces++;
        run.baselines++;
        continue;
      }
      const claimed = await db.prepare('UPDATE crm_dq_snapshots SET checked_at = ? WHERE workspace_id = ? AND checked_at = ?').run(nowIso, ws, snap.checked_at);
      if (!claimed.changes) continue;
      run.workspaces++;
      const next = await countIssues(ws, db, now);
      await db.prepare('UPDATE crm_dq_snapshots SET counts = ? WHERE workspace_id = ?').run(JSON.stringify(next), ws);
      if (now.getTime() - Date.parse(snap.checked_at) > DQ_ALERT_STALE_MS) {
        run.baselines++;
        continue;
      }
      const grown = grownKinds(parseCounts(snap.counts), next);
      if (!grown.length) continue;
      const added = grown.reduce((n, g) => n + g.added, 0);
      const href = alertHref(grown);
      for (const personId of admins) {
        const locale = await recipientLocale(personId);
        const row = await createCrmNotification(
          'dataQuality',
          {
            userId: personId,
            type: 'crm_data_quality',
            title: localized('crmDataQualityNew', { count: added.toLocaleString(locale) }),
            body: alertBody(grown, locale),
            href,
            sourceType: 'crm_data_quality',
            sourceId: ws,
            meta: { grown },
          },
          { unlessUnread: true },
        );
        if (row) run.notified++;
      }
    } catch {
      /* un workspace no frena al resto */
    }
  }
  return run;
}
