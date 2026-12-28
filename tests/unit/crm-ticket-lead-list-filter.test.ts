/**
 * CRM: "Miembro de la lista" en los índices de tickets y de leads (como el
 * filtro de HubSpot). La tabla, el tablero y "Exportar la vista" traen solo
 * los miembros de la lista estática elegida; una lista de otro objeto, una
 * activa o una de otro workspace no trae nada. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { addListMembers, createList } from '@/lib/crm';
import { createTicket, listTickets, listTicketsForBoard, listTicketsForExport, ticketFilterFromState } from '@/lib/crm-tickets';
import { createLead, listLeads, listLeadsForBoard, listLeadsView } from '@/lib/crm-leads';
import { leadViewFilter } from '@/lib/crm-export-records';
import { makeUser } from './helpers';

describe('filtro "Miembro de la lista" en tickets y leads', () => {
  it('tickets: tabla, tablero y export de la vista solo con los miembros', async () => {
    const u = await makeUser('tlf-tickets');
    const other = await makeUser('tlf-tickets-other');
    const a = await createTicket(u.id, { name: 'Escalado uno' });
    const b = await createTicket(u.id, { name: 'Escalado dos' });
    await createTicket(u.id, { name: 'Fuera de la lista' });
    const list = await createList(u.id, { name: 'Escalados', entity: 'tickets', kind: 'static' });
    expect(await addListMembers(u.id, list.id, [a.id, b.id])).toBe(2);

    const all = await listTickets(u.id, {});
    expect(all.total).toBe(3);
    const inList = await listTickets(u.id, { listId: list.id });
    expect(inList.total).toBe(2);
    expect(inList.rows.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());

    const board = await listTicketsForBoard(u.id, { listId: list.id });
    expect(board.reduce((n, s) => n + s.count, 0)).toBe(2);

    // "Exportar la vista" toma la lista del estado de la vista (el param `list`).
    const filter = ticketFilterFromState({ list: list.id }, u.id);
    expect(filter.listId).toBe(list.id);
    expect((await listTicketsForExport(u.id, filter, 100)).total).toBe(2);

    // Una lista de leads, una activa o una de otro workspace no trae tickets.
    const leadList = await createList(u.id, { name: 'De leads', entity: 'leads', kind: 'static' });
    expect((await listTickets(u.id, { listId: leadList.id })).total).toBe(0);
    const active = await createList(u.id, { name: 'Activa', entity: 'tickets', kind: 'dynamic' });
    expect((await listTickets(u.id, { listId: active.id })).total).toBe(0);
    const foreign = await createList(other.id, { name: 'Ajena', entity: 'tickets', kind: 'static' });
    expect((await listTickets(u.id, { listId: foreign.id })).total).toBe(0);
  });

  it('leads: tabla, tablero y export de la vista solo con los miembros', async () => {
    const u = await makeUser('tlf-leads');
    const x = await createLead(u.id, { name: 'Para llamar' });
    await createLead(u.id, { name: 'Otro lead' });
    const list = await createList(u.id, { name: 'Llamar hoy', entity: 'leads', kind: 'static' });
    expect(await addListMembers(u.id, list.id, [x.id])).toBe(1);

    expect((await listLeads(u.id, {})).total).toBe(2);
    const inList = await listLeads(u.id, { listId: list.id });
    expect(inList.rows.map((r) => r.id)).toEqual([x.id]);

    const board = await listLeadsForBoard(u.id, { listId: list.id });
    expect(board.reduce((n, s) => n + s.count, 0)).toBe(1);

    const view = leadViewFilter(new URLSearchParams({ list: list.id }));
    expect(view.listId).toBe(list.id);
    expect((await listLeadsView(u.id, view, 100)).total).toBe(1);

    const ticketList = await createList(u.id, { name: 'De tickets', entity: 'tickets', kind: 'static' });
    expect((await listLeads(u.id, { listId: ticketList.id })).total).toBe(0);
  });
});
