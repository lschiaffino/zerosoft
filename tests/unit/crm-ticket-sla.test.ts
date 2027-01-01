/**
 * CRM: SLAs de tickets (como los de HubSpot). El estado de cada meta, la
 * política que se guarda por prioridad, la primera respuesta del timeline y
 * el filtro "SLA vencido / por vencer" de la tabla, el tablero y la
 * exportación. Datos inventados; la hora es fija (no depende de cuándo corre).
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createActivity } from '@/lib/crm';
import { createTicket, listTickets, listTicketsForBoard, listTicketsForExport, ticketFilterFromState } from '@/lib/crm-tickets';
import {
  firstResponses,
  getTicketSlaPolicy,
  sanitizeSlaPolicy,
  saveTicketSlaPolicy,
  slaGoalState,
  splitMinutes,
  ticketSla,
  worstSlaStatus,
} from '@/lib/crm-ticket-sla';
import { makeUser } from './helpers';

const T0 = '2026-03-02 10:00:00';
const at = (min: number) => Date.parse('2026-03-02T10:00:00Z') + min * 60_000;
const dbAt = (min: number) => new Date(at(min)).toISOString().slice(0, 19).replace('T', ' ');

describe('estado de una meta de SLA', () => {
  it('en curso, vence pronto (último cuarto), vencida, cumplida e incumplida', () => {
    expect(slaGoalState(T0, 60, null, at(10))).toEqual({ minutes: 60, dueAt: '2026-03-02 11:00:00', status: 'on_track' });
    expect(slaGoalState(T0, 60, null, at(45))?.status).toBe('due_soon');
    expect(slaGoalState(T0, 60, null, at(61))?.status).toBe('overdue');
    expect(slaGoalState(T0, 60, dbAt(59), at(500))?.status).toBe('met');
    expect(slaGoalState(T0, 60, dbAt(61), at(500))?.status).toBe('missed');
    expect(slaGoalState('no es fecha', 60, null, at(0))).toBeNull();
    expect(slaGoalState(T0, 0, null, at(0))).toBeNull();
  });

  it('las metas del ticket salen de su prioridad; sin prioridad o sin política, ninguna', () => {
    const policy = { high: { response: 60, close: 1440 } };
    const t = { priority: 'high', created_at: T0, closed_at: null, first_response_at: dbAt(30) };
    const sla = ticketSla(t, policy, at(120));
    expect(sla.response?.status).toBe('met');
    expect(sla.close?.status).toBe('on_track');
    expect(worstSlaStatus(sla)).toBe('on_track');
    expect(ticketSla({ ...t, priority: 'low' }, policy, at(120))).toEqual({});
    expect(ticketSla({ ...t, priority: '' }, policy, at(120))).toEqual({});
    // Sin respuesta y ya vencida: lo peor manda.
    expect(worstSlaStatus(ticketSla({ ...t, first_response_at: null }, policy, at(120)))).toBe('overdue');
    // Cerrado sin respuesta: la respuesta cuenta al cierre.
    expect(ticketSla({ ...t, first_response_at: null, closed_at: dbAt(50) }, policy, at(120)).response?.status).toBe('met');
  });

  it('la política del panel se limpia: prioridades conocidas y minutos entre 1 y un año', () => {
    expect(sanitizeSlaPolicy({ high: { response: '90', close: 0 }, urgent: { response: -5 }, bogus: { response: 10 }, low: { close: 10 ** 9 } })).toEqual({
      high: { response: 90, close: null },
      low: { response: null, close: 365 * 1440 },
    });
    expect(sanitizeSlaPolicy(null)).toEqual({});
    expect(splitMinutes(2880)).toEqual({ value: 2, unit: 'days' });
    expect(splitMinutes(180)).toEqual({ value: 3, unit: 'hours' });
    expect(splitMinutes(45)).toEqual({ value: 45, unit: 'minutes' });
  });
});

describe('SLAs guardados y el filtro del listado', () => {
  it('guarda y lee la política por workspace; lo que no viene queda sin meta', async () => {
    const u = await makeUser('sla-policy');
    const other = await makeUser('sla-policy-other');
    await saveTicketSlaPolicy(u.id, { urgent: { response: 30, close: 240 }, high: { response: 120, close: null } });
    expect(await getTicketSlaPolicy(u.id)).toEqual({ urgent: { response: 30, close: 240 }, high: { response: 120, close: null } });
    expect(await getTicketSlaPolicy(other.id)).toEqual({});
    await saveTicketSlaPolicy(u.id, { urgent: { response: 15, close: null } });
    expect(await getTicketSlaPolicy(u.id)).toEqual({ urgent: { response: 15, close: null } });
  });

  it('primera respuesta: el primer email o llamada saliente del ticket, no una nota ni una llamada entrante', async () => {
    const u = await makeUser('sla-first');
    const a = await createTicket(u.id, { name: 'Con respuesta', priority: 'high' });
    const b = await createTicket(u.id, { name: 'Solo nota', priority: 'high' });
    await createActivity(u.id, { type: 'note', body: 'interna', ticketId: b.id });
    await createActivity(u.id, { type: 'call', direction: 'inbound', subject: 'llamó', ticketId: b.id });
    await createActivity(u.id, { type: 'call', direction: 'outbound', subject: 'devolví', ticketId: a.id });
    const map = await firstResponses(u.id, [a.id, b.id]);
    expect(map.has(a.id)).toBe(true);
    expect(map.has(b.id)).toBe(false);
  });

  it('vencido y por vencer en la tabla, el tablero y la exportación de la vista', async () => {
    const u = await makeUser('sla-filter');
    await saveTicketSlaPolicy(u.id, { high: { response: 60, close: 1440 }, low: { response: null, close: 1440 } });
    const db = getDb();
    const mk = async (name: string, priority: 'high' | 'low' | '', createdMin: number) => {
      const t = await createTicket(u.id, { name, priority });
      await db.prepare('UPDATE crm_tickets SET created_at = ? WHERE id = ?').run(dbAt(createdMin), t.id);
      return t;
    };
    // "Ahora" = minuto 0. Sin respuesta hace 90 min (high: respuesta vencida).
    const late = await mk('Sin respuesta', 'high', -90);
    // Respondido, creado hace 90 min: la respuesta está hecha y el cierre (1 día) en curso.
    const answered = await mk('Respondido', 'high', -90);
    await createActivity(u.id, { type: 'email', direction: 'out', subject: 'hola', ticketId: answered.id });
    // Creado hace 50 min sin respuesta: le quedan 10 de 60 (vence pronto).
    const soon = await mk('Por vencer', 'high', -50);
    // Low, creado hace 20 h: le quedan 4 de 24 h de cierre (vence pronto).
    const lowSoon = await mk('Low cerca', 'low', -1200);
    // Sin prioridad y viejo: sin SLA, nunca aparece.
    await mk('Sin prioridad', '', -100000);
    const now = dbAt(0);

    const ids = async (sla: 'overdue' | 'due_soon') => (await listTickets(u.id, { sla, slaNow: now })).rows.map((r) => r.id).sort();
    expect(await ids('overdue')).toEqual([late.id]);
    expect(await ids('due_soon')).toEqual([soon.id, lowSoon.id].sort());
    expect((await listTickets(u.id, {})).total).toBe(5);

    // Cerrar el vencido lo saca del filtro.
    await db.prepare('UPDATE crm_tickets SET closed_at = ? WHERE id = ?').run(now, late.id);
    expect(await ids('overdue')).toEqual([]);

    const board = await listTicketsForBoard(u.id, { sla: 'due_soon', slaNow: now });
    expect(board.reduce((n, s) => n + s.count, 0)).toBe(2);
    const filter = ticketFilterFromState({ sla: 'due_soon' }, u.id);
    expect(filter.sla).toBe('due_soon');
    expect(ticketFilterFromState({ sla: 'nope' }, u.id).sla).toBeUndefined();
    expect((await listTicketsForExport(u.id, { ...filter, slaNow: now }, 100)).total).toBe(2);

    // Otro workspace sin política: el filtro no trae nada.
    const other = await makeUser('sla-filter-other');
    await createTicket(other.id, { name: 'Ajeno', priority: 'high' });
    expect((await listTickets(other.id, { sla: 'overdue' })).total).toBe(0);
  });
});
