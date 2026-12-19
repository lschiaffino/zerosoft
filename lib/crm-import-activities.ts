/**
 * CRM — import de actividades desde un CSV o Excel (notas, llamadas, reuniones, tareas y emails), como el
 * import de actividades de HubSpot. Server-only. Las filas llegan mapeadas y saneadas por app/api/crm/import.
 *
 * - Cada fila crea una actividad. Con el Record ID de una actividad que quien importa ve, la actualiza
 *   ("update") o se saltea ("skip").
 * - La actividad se asocia a registros que ya existen y que quien importa ve: el contacto por Record ID o
 *   email, la empresa por Record ID, dominio o nombre, y el deal por Record ID o nombre. El import no crea
 *   registros: lo que no aparece queda como aviso. Una fila sin ningún registro solo entra si es una tarea
 *   (va a la lista de tareas), como en el import desde la API de HubSpot.
 * - La fecha es cuándo pasó (notas, llamadas y emails), cuándo empieza (reuniones) o cuándo vence (tareas).
 * - Deshacer desde el historial manda a la papelera las actividades que creó.
 */
import { createActivity, updateActivity, type ActivityInput } from './crm';
import { getDb, type Db } from './db';
import { hasEmailSql } from './crm-contact-email';
import { htmlToText } from './crm-import-source';
import { activityScopeSql, type OwnerScope } from './crm-visibility';
import { DEFAULT_CALL_OUTCOMES } from './crm-calls';
import { MEETING_OUTCOMES } from './crm-meetings-shared';
import type { ActivityType } from './crm-constants';
import type { TaskStatus } from './tasks-shared';
import {
  cleanDomain,
  emptyResult,
  extractEmails,
  findByRecordId,
  findCompany,
  ImportLog,
  inScope,
  norm,
  parseImportDate,
  recordIdNotFound,
  recordImport,
  resolveOwner,
  workspacePeople,
  type ImportMode,
  type ImportOpts,
  type ImportResult,
} from './crm-import';

export interface MappedActivityRow {
  /** Record ID de una actividad de este workspace: la fila actualiza esa actividad. */
  recordId?: string;
  /** Nota, llamada, reunión, tarea o email (por nombre, en cualquiera de los tres idiomas o como lo exporta HubSpot). */
  activityType?: string;
  subject?: string;
  body?: string;
  /** Cuándo pasó (nota, llamada, email), cuándo empieza (reunión) o cuándo vence (tarea). */
  activityDate?: string;
  /** Solo tareas: no empezada, en curso, esperando, postergada o completada. */
  taskStatus?: string;
  /** Llamadas y emails: entrante o saliente. */
  direction?: string;
  /** Llamadas y reuniones. */
  outcome?: string;
  /** Minutos ("30", "1h 30m", "00:05:12"). */
  duration?: string;
  ownerEmail?: string;
  contactRecordId?: string;
  contactEmail?: string;
  companyRecordId?: string;
  companyName?: string;
  companyDomain?: string;
  dealRecordId?: string;
  dealName?: string;
}

// ---------- Normalización (puro) ----------

const TYPE_ALIASES: Record<string, { type: ActivityType; direction?: 'inbound' | 'outbound' }> = {
  note: { type: 'note' }, notes: { type: 'note' }, nota: { type: 'note' }, notas: { type: 'note' },
  call: { type: 'call' }, calls: { type: 'call' }, phonecall: { type: 'call' }, llamada: { type: 'call' }, llamadas: { type: 'call' },
  ligacao: { type: 'call' }, ligacoes: { type: 'call' }, chamada: { type: 'call' },
  meeting: { type: 'meeting' }, meetings: { type: 'meeting' }, reunion: { type: 'meeting' }, reuniones: { type: 'meeting' },
  reuniao: { type: 'meeting' }, reunioes: { type: 'meeting' },
  task: { type: 'task' }, tasks: { type: 'task' }, todo: { type: 'task' }, tarea: { type: 'task' }, tareas: { type: 'task' },
  tarefa: { type: 'task' }, tarefas: { type: 'task' },
  email: { type: 'email' }, emails: { type: 'email' }, mail: { type: 'email' }, correo: { type: 'email' },
  // Tipos del export de HubSpot.
  incomingemail: { type: 'email', direction: 'inbound' },
  forwardedemail: { type: 'email', direction: 'outbound' },
};

/** Tipo de actividad por nombre; null si no se reconoce. */
export function importActivityType(raw: string | undefined): { type: ActivityType; direction?: 'inbound' | 'outbound' } | null {
  const v = norm(raw ?? '');
  return v ? (TYPE_ALIASES[v] ?? null) : null;
}

const DIRECTION_ALIASES: Record<string, 'inbound' | 'outbound'> = {
  inbound: 'inbound', incoming: 'inbound', in: 'inbound', received: 'inbound', entrante: 'inbound', recibida: 'inbound',
  recibido: 'inbound', recebida: 'inbound', recebido: 'inbound',
  outbound: 'outbound', outgoing: 'outbound', out: 'outbound', sent: 'outbound', saliente: 'outbound', enviada: 'outbound',
  enviado: 'outbound', realizada: 'outbound', efetuada: 'outbound',
};

export function importDirection(raw: string | undefined): 'inbound' | 'outbound' | null {
  return DIRECTION_ALIASES[norm(raw ?? '')] ?? null;
}

const TASK_STATUS_ALIASES: Record<string, TaskStatus> = {
  notstarted: 'not_started', open: 'not_started', todo: 'not_started', noempezada: 'not_started', pendiente: 'not_started',
  naoiniciada: 'not_started', pendente: 'not_started',
  inprogress: 'in_progress', encurso: 'in_progress', enprogreso: 'in_progress', emandamento: 'in_progress',
  waiting: 'waiting', esperando: 'waiting', aguardando: 'waiting',
  deferred: 'deferred', postergada: 'deferred', pospuesta: 'deferred', adiada: 'deferred',
  completed: 'completed', complete: 'completed', done: 'completed', completada: 'completed', hecha: 'completed',
  terminada: 'completed', concluida: 'completed', feita: 'completed',
};

export function importTaskStatus(raw: string | undefined): TaskStatus | null {
  return TASK_STATUS_ALIASES[norm(raw ?? '')] ?? null;
}

const CALL_OUTCOME_ALIASES: Record<string, string> = {
  connected: 'connected', conectada: 'connected', atendida: 'connected', contestada: 'connected', conectado: 'connected',
  leftvoicemail: 'left_voicemail', voicemail: 'left_voicemail', leftlivemessage: 'left_voicemail', buzon: 'left_voicemail',
  correodevoz: 'left_voicemail', caixapostal: 'left_voicemail',
  noanswer: 'no_answer', sinrespuesta: 'no_answer', noatendio: 'no_answer', naoatendeu: 'no_answer', semresposta: 'no_answer',
  busy: 'busy', ocupado: 'busy',
  wrongnumber: 'wrong_number', numeroequivocado: 'wrong_number', numeroerrado: 'wrong_number',
};

const MEETING_OUTCOME_ALIASES: Record<string, string> = {
  scheduled: 'scheduled', programada: 'scheduled', agendada: 'scheduled',
  completed: 'completed', completada: 'completed', realizada: 'completed', concluida: 'completed',
  rescheduled: 'rescheduled', reprogramada: 'rescheduled', reagendada: 'rescheduled',
  noshow: 'no_show', ausente: 'no_show', nosepresento: 'no_show', naocompareceu: 'no_show',
  canceled: 'canceled', cancelled: 'canceled', cancelada: 'canceled',
};

/**
 * Resultado de una llamada o reunión. Llamadas: los de siempre por nombre y, si no, el texto tal cual (cada
 * workspace configura los suyos como texto libre). Reuniones: solo los de HubSpot; otro valor da null.
 */
export function importOutcome(type: ActivityType, raw: string | undefined): string | null {
  const v = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!v) return null;
  if (type === 'meeting') {
    const hit = MEETING_OUTCOME_ALIASES[norm(v)];
    return hit && (MEETING_OUTCOMES as readonly string[]).includes(hit) ? hit : null;
  }
  if (type === 'call') {
    const hit = CALL_OUTCOME_ALIASES[norm(v)];
    return hit && (DEFAULT_CALL_OUTCOMES as readonly string[]).includes(hit) ? hit : v.slice(0, 60);
  }
  return null;
}

/**
 * Duración en minutos: "30" (minutos), "30 min", "90s", "1h 30m", "1:30" (h:mm) o "00:05:12" (h:mm:ss,
 * como el export de llamadas de HubSpot). Redondea al minuto; null si no se entiende.
 */
export function importDurationMinutes(raw: string | undefined): number | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return null;
  let m = /^(\d+(?:[.,]\d+)?)$/.exec(v);
  if (m) return clampMinutes(Number(m[1].replace(',', '.')));
  m = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(v);
  if (m) {
    const [h, mm, ss] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
    if (mm > 59 || ss > 59) return null;
    return clampMinutes(h * 60 + mm + ss / 60);
  }
  const units = [...v.matchAll(/(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|hour|hours|hora|horas|m|min|mins|minute|minutes|minuto|minutos|s|sec|secs|second|seconds|segundo|segundos)\b/g)];
  if (!units.length || units.map((u) => u[0]).join('').replace(/\s/g, '') !== v.replace(/\s/g, '')) return null;
  let total = 0;
  for (const u of units) {
    const n = Number(u[1].replace(',', '.'));
    total += u[2].startsWith('h') ? n * 60 : u[2].startsWith('s') ? n / 60 : n;
  }
  return clampMinutes(total);
}

function clampMinutes(n: number): number | null {
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.round(n), 24 * 60 * 7);
}

const pad = (n: number) => String(n).padStart(2, '0');

function dbStamp(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/**
 * Fecha y hora → 'YYYY-MM-DD HH:MM:SS' en UTC. Acepta ISO (con zona o sin ella, que se toma como UTC),
 * "YYYY-MM-DD HH:MM", MM/DD/YYYY o DD/MM/YYYY con hora opcional (y AM/PM), y milisegundos desde 1970 (como
 * algunos exports de HubSpot). Sin hora: el mediodía UTC, para que el día no cambie en ninguna zona. Null si
 * no es una fecha.
 */
export function parseImportDateTime(raw: string | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  if (/^\d{12,13}$/.test(v)) {
    const d = new Date(Number(v));
    return Number.isNaN(d.getTime()) ? null : dbStamp(d);
  }
  const ymd = parseImportDate(v);
  if (!ymd) return null;
  const time = /(?:[T\s])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm|a\.m\.|p\.m\.)?\s*(z|[+-]\d{2}:?\d{2})?$/i.exec(v);
  if (!time) return `${ymd} 12:00:00`;
  let h = Number(time[1]);
  const min = Number(time[2]);
  const sec = Number(time[3] ?? 0);
  const ampm = time[4]?.toLowerCase().replace(/\./g, '');
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59 || sec > 59) return null;
  let ms = Date.parse(`${ymd}T${pad(h)}:${pad(min)}:${pad(sec)}Z`);
  const zone = time[5]?.toLowerCase();
  if (zone && zone !== 'z') {
    const zm = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
    if (!zm) return null;
    const offset = (Number(zm[2]) * 60 + Number(zm[3])) * (zm[1] === '+' ? 1 : -1);
    ms -= offset * 60_000;
  }
  return Number.isNaN(ms) ? null : dbStamp(new Date(ms));
}

// ---------- Import ----------

type Assoc = { contactId?: string; companyId?: string; dealId?: string };

async function findContact(
  db: Db,
  userId: string,
  raw: MappedActivityRow,
  scope: OwnerScope | undefined,
  rowNo: number,
  warnings: string[],
): Promise<string | undefined> {
  const recordId = raw.contactRecordId?.trim();
  if (recordId) {
    const hit = await findByRecordId<{ id: string }>(db, 'crm_contacts', userId, recordId, scope);
    if (hit) return hit.id;
    warnings.push(`Row ${rowNo}: contact record ID "${recordId.slice(0, 64)}" not found, not associated`);
  }
  if (!raw.contactEmail?.trim()) return undefined;
  const [first] = extractEmails(raw.contactEmail);
  if (!first) {
    warnings.push(`Row ${rowNo}: no valid email in the contact column, not associated`);
    return undefined;
  }
  const c = inScope('crm_contacts', scope);
  const found = (await db
    .prepare(
      `SELECT id FROM crm_contacts WHERE user_id = ? AND ${hasEmailSql('crm_contacts')}${c.sql}
       ORDER BY (lower(trim(email)) = lower(trim(?))) DESC, created_at ASC, id ASC LIMIT 1`,
    )
    .get(userId, first.email, first.email, ...c.args, first.email)) as { id: string } | undefined;
  if (!found) warnings.push(`Row ${rowNo}: no contact with that email, not associated`);
  return found?.id;
}

async function findDeal(
  db: Db,
  userId: string,
  raw: MappedActivityRow,
  scope: OwnerScope | undefined,
  rowNo: number,
  warnings: string[],
): Promise<string | undefined> {
  const recordId = raw.dealRecordId?.trim();
  if (recordId) {
    const hit = await findByRecordId<{ id: string }>(db, 'crm_deals', userId, recordId, scope);
    if (hit) return hit.id;
    warnings.push(`Row ${rowNo}: deal record ID "${recordId.slice(0, 64)}" not found, not associated`);
  }
  const name = raw.dealName?.trim();
  if (!name) return undefined;
  const c = inScope('crm_deals', scope);
  const rows = (await db
    .prepare(`SELECT id FROM crm_deals WHERE user_id = ? AND lower(name) = lower(?)${c.sql} ORDER BY created_at, id LIMIT 2`)
    .all(userId, name, ...c.args)) as Array<{ id: string }>;
  if (rows.length === 1) return rows[0].id;
  warnings.push(
    rows.length
      ? `Row ${rowNo}: several deals are called "${name.slice(0, 80)}", not associated (use the deal record ID)`
      : `Row ${rowNo}: deal "${name.slice(0, 80)}" not found, not associated`,
  );
  return undefined;
}

async function findCompanyFor(
  db: Db,
  userId: string,
  raw: MappedActivityRow,
  scope: OwnerScope | undefined,
  rowNo: number,
  warnings: string[],
): Promise<string | undefined> {
  const recordId = raw.companyRecordId?.trim();
  if (recordId) {
    const hit = await findByRecordId<{ id: string }>(db, 'crm_companies', userId, recordId, scope);
    if (hit) return hit.id;
    warnings.push(`Row ${rowNo}: company record ID "${recordId.slice(0, 64)}" not found, not associated`);
  }
  const name = raw.companyName?.trim();
  const domain = cleanDomain(raw.companyDomain);
  if (!name && !domain) return undefined;
  const hit = await findCompany(userId, { name, domain }, db, false, scope);
  if (!hit) warnings.push(`Row ${rowNo}: company "${(domain || name || '').slice(0, 80)}" not found, not associated`);
  return hit?.id;
}

/**
 * Importa actividades (ver el comentario del módulo). `opts.linkScope` es lo que ve quien importa: solo
 * asocia y actualiza lo que esa persona ve.
 */
export async function importActivities(
  userId: string,
  rows: MappedActivityRow[],
  mode: ImportMode,
  opts: ImportOpts = {},
): Promise<ImportResult> {
  const result = emptyResult(rows.length);
  const log = new ImportLog();
  const db = getDb();
  const people = await workspacePeople(userId, db);
  const scope = opts.linkScope;
  const actScope = activityScopeSql('a', scope);
  const nowStamp = dbStamp(new Date());

  for (const [i, raw] of rows.entries()) {
    const rowNo = i + 1;
    const recordId = (raw.recordId ?? '').trim();
    const existing = recordId
      ? ((await db
          .prepare(`SELECT a.id, a.type FROM crm_activities a WHERE a.user_id = ? AND a.id = ?${actScope.sql ? ` AND ${actScope.sql}` : ''}`)
          .get(userId, recordId, ...actScope.args)) as { id: string; type: ActivityType } | undefined)
      : undefined;
    if (recordId && !existing) {
      result.errors.push(recordIdNotFound(rowNo, recordId.slice(0, 64)));
      continue;
    }
    if (existing && mode === 'skip') {
      result.skipped++;
      log.done.add(rowNo);
      continue;
    }

    let kind = raw.activityType?.trim() ? importActivityType(raw.activityType) : null;
    if (raw.activityType?.trim() && !kind) {
      result.errors.push(`Row ${rowNo}: activity type "${raw.activityType.slice(0, 60)}" not recognised, skipped`);
      continue;
    }
    if (!kind) kind = { type: existing?.type ?? 'note' };
    const type = kind.type;

    const subject = (raw.subject ?? '').trim().slice(0, 300);
    const rawBody = (raw.body ?? '').trim();
    const body = (/<[a-z/][^>]*>/i.test(rawBody) ? htmlToText(rawBody) : rawBody).slice(0, 20_000);
    if (!existing && !subject && !body && type !== 'meeting' && type !== 'call') {
      result.errors.push(`Row ${rowNo}: empty ${type === 'task' ? 'task (no subject)' : type}, skipped`);
      continue;
    }

    let at: string | null = null;
    if (raw.activityDate?.trim()) {
      at = parseImportDateTime(raw.activityDate);
      if (!at) result.errors.push(`Row ${rowNo}: date "${raw.activityDate.slice(0, 40)}" not recognised, used today`);
    }
    // Lo que ya pasó (nota, llamada, email) no queda en el futuro: las fechas de actividad de cada registro
    // dependen de eso.
    if (at && at > nowStamp && (type === 'note' || type === 'call' || type === 'email')) {
      result.errors.push(`Row ${rowNo}: date is in the future, used today`);
      at = null;
    }

    let direction: 'inbound' | 'outbound' | undefined = kind.direction;
    if (raw.direction?.trim()) {
      const d = importDirection(raw.direction);
      if (d && (type === 'call' || type === 'email')) direction = d;
      else if (!d) result.errors.push(`Row ${rowNo}: direction "${raw.direction.slice(0, 40)}" not recognised, left out`);
    }
    let outcome: string | undefined;
    if (raw.outcome?.trim() && (type === 'call' || type === 'meeting')) {
      outcome = importOutcome(type, raw.outcome) ?? undefined;
      if (!outcome) result.errors.push(`Row ${rowNo}: outcome "${raw.outcome.slice(0, 40)}" not recognised, left out`);
    }
    let durationMin: number | undefined;
    if (raw.duration?.trim() && (type === 'call' || type === 'meeting')) {
      const d = importDurationMinutes(raw.duration);
      if (d === null) result.errors.push(`Row ${rowNo}: duration "${raw.duration.slice(0, 40)}" not recognised, left out`);
      else durationMin = d;
    }
    let status: TaskStatus | undefined;
    if (raw.taskStatus?.trim() && type === 'task') {
      status = importTaskStatus(raw.taskStatus) ?? undefined;
      if (!status) result.errors.push(`Row ${rowNo}: task status "${raw.taskStatus.slice(0, 40)}" not recognised, left open`);
    }
    const ownerId = resolveOwner(people, raw.ownerEmail, rowNo, result.errors);

    const assoc: Assoc = {
      contactId: await findContact(db, userId, raw, scope, rowNo, result.errors),
      companyId: await findCompanyFor(db, userId, raw, scope, rowNo, result.errors),
      dealId: await findDeal(db, userId, raw, scope, rowNo, result.errors),
    };
    const linked = !!(assoc.contactId || assoc.companyId || assoc.dealId);
    if (!existing && !linked && type !== 'task') {
      result.errors.push(`Row ${rowNo}: no contact, company or deal to associate it with, skipped`);
      continue;
    }

    const fields: ActivityInput = {
      type,
      ...(subject ? { subject } : {}),
      ...(body ? { body } : {}),
      ...(direction ? { direction } : {}),
      ...(outcome ? { outcome } : {}),
      ...(durationMin !== undefined ? { durationMin } : {}),
      ...(ownerId ? { ownerId } : {}),
      ...(assoc.contactId ? { contactId: assoc.contactId } : {}),
      ...(assoc.companyId ? { companyId: assoc.companyId } : {}),
      ...(assoc.dealId ? { dealId: assoc.dealId } : {}),
      // Reuniones: empiezan en due_at; tareas: vencen ahí.
      ...(at && (type === 'meeting' || type === 'task') ? { dueAt: at } : {}),
      ...(status ? { status } : {}),
    };

    if (existing) {
      await updateActivity(userId, existing.id, fields);
      if (at && type !== 'task') {
        await db.prepare('UPDATE crm_activities SET created_at = ? WHERE id = ? AND user_id = ?').run(at < nowStamp ? at : nowStamp, existing.id, userId);
      }
      result.updated++;
      log.done.add(rowNo);
      continue;
    }

    const created = await createActivity(userId, { ...fields, ownerId: ownerId ?? opts.source?.actorId ?? null });
    // La fecha de la actividad: el timeline y las fechas de actividad del registro salen de created_at.
    if (at && type !== 'task') {
      const stamp = at < nowStamp ? at : nowStamp;
      await db
        .prepare('UPDATE crm_activities SET created_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(stamp, stamp, created.id, userId);
    }
    // Una tarea abierta que ya venció no dispara "tarea vencida" al entrar (como en el import de HubSpot).
    if (type === 'task' && at && at <= nowStamp && status !== 'completed') {
      await db.prepare('UPDATE crm_activities SET due_fired_at = ? WHERE id = ? AND user_id = ?').run(nowStamp, created.id, userId);
    }
    result.created++;
    log.done.add(rowNo);
    log.add('activity', created.id);
  }
  await recordImport(userId, 'activities', mode, result, log, opts.source, db);
  return result;
}
