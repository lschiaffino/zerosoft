/**
 * Lines: los CSV de chats, tickets y tareas. Los arman la descarga (/api/groups/export) y las exportaciones
 * programadas (lib/chat-exports.ts) con lo que ve quien los pide o recibe. Server-only.
 */
import { listChats, listPropertyDefs, propertyText, type PropertyFilter } from './groups';
import { listTickets, type TicketQuery } from './groups-tickets';
import { listGroupTasks } from './groups-tasks';
import { maskPhoneText, ticketsForViewer, type GroupsViewer } from './groups-access';

/** Celda CSV: comillas si hace falta y sin fórmulas (= + - @ al inicio). */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export interface CsvResult {
  csv: string;
  /** Filas de datos (sin el encabezado). */
  rows: number;
}

/** Los chats abiertos y cerrados que ve quien mira, con sus propiedades. */
export async function linesChatsCsv(ws: string, viewer: GroupsViewer): Promise<CsvResult> {
  const defs = await listPropertyDefs(ws, 'chat');
  const { rows } = await listChats(ws, viewer.me, { filter: 'all', limit: 200, viewer });
  const closed = await listChats(ws, viewer.me, { filter: 'closed', limit: 200, viewer });
  const all = [...rows, ...closed.rows];
  return {
    rows: all.length,
    csv: toCsv([
      ['id', 'kind', 'name', 'phone', 'members', 'status', 'assigned_to', 'labels', 'last_message_at', 'awaiting_since', 'crm_company_id', 'crm_contact_id', ...defs.map((d) => d.label)],
      ...all.map((c) => [
        c.id,
        c.kind,
        c.name,
        c.phone,
        c.memberCount,
        c.status,
        c.assignedTo,
        c.labels.map((l) => l.name).join('; '),
        c.lastMessageAt,
        c.awaitingSince,
        c.crmCompanyId,
        c.crmContactId,
        ...defs.map((d) => propertyText(c.properties[d.key], d.type)),
      ]),
    ]),
  };
}

/** Los tickets (con los filtros de la pantalla de tickets) de los chats que ve quien mira. */
export async function linesTicketsCsv(ws: string, viewer: GroupsViewer, query: TicketQuery = {}): Promise<CsvResult> {
  const defs = await listPropertyDefs(ws, 'ticket');
  const tickets = await ticketsForViewer(viewer, await listTickets(ws, { status: 'all', ...query, limit: 500 }));
  return {
    rows: tickets.length,
    csv: toCsv([
      ['number', 'title', 'status', 'priority', 'assignee_id', 'chat', 'source', 'created_at', 'due_at', 'first_response_at', 'resolved_at', 'breached', ...defs.map((d) => d.label)],
      ...tickets.map((t) => [
        t.number,
        t.title,
        t.status,
        t.priority,
        t.assigneeId,
        t.chatName,
        t.source,
        t.createdAt,
        t.dueAt,
        t.firstResponseAt,
        t.resolvedAt,
        t.breached ? 'yes' : 'no',
        ...defs.map((d) => propertyText(t.fields[d.key], d.type)),
      ]),
    ]),
  };
}

/** Las tareas de los chats (abiertas y hechas) que ve quien mira. */
export async function linesTasksCsv(ws: string, viewer: GroupsViewer): Promise<CsvResult> {
  const tasks = await listGroupTasks(ws, viewer.me, { status: 'all', limit: 500, viewer });
  return {
    rows: tasks.length,
    csv: toCsv([
      ['title', 'status', 'priority', 'due_at', 'owner', 'chat', 'created_at', 'notes'],
      ...tasks.map((t) => [t.title, t.done ? 'done' : 'open', t.priority, t.dueAt, t.ownerName, t.chatName, t.createdAt, viewer.mask ? maskPhoneText(t.notes) : t.notes]),
    ]),
  };
}

/** Lee los filtros por campo propio de la URL (?fields=[...]). */
export function jsonFilters(raw: string | null): PropertyFilter[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v)
      ? v.slice(0, 10).map((f) => {
          const o = (f ?? {}) as Record<string, unknown>;
          return { key: String(o.key ?? ''), op: (['set', 'unset'].includes(String(o.op)) ? o.op : 'is') as PropertyFilter['op'], value: o.value == null ? undefined : String(o.value) };
        })
      : [];
  } catch {
    return [];
  }
}
