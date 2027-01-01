import { describe, expect, it } from 'vitest';
import { createActivity, createCompany, createContact, createCustomField } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { createTicket, ensureTicketPipelines } from '@/lib/crm-tickets';
import { addTicketContact } from '@/lib/crm-ticket-contacts';
import { builderCustomFields, drillReport, ReportError, runReport as runReportFor } from '@/lib/crm-custom-reports';
import { configObjectsValid, reportConfigSchema, type ReportAggregateResult, type ReportRecordsResult } from '@/lib/crm-report-builder';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { makeScope } from '@/lib/crm-visibility';
import { makeUser } from './helpers';

/**
 * Reportes propios sobre tickets (como los reportes de help desk de HubSpot): fuente Tickets con
 * pipeline, etapa, prioridad, fuente, owner, abierto, tiempo hasta la primera respuesta y hasta el
 * cierre, asociados (contactos, empresa principal, deal), campos propios con sus permisos, visibilidad
 * por owner y el detalle de un segmento.
 */
const owner = (ws: string) => ({ workspaceId: ws, personId: ws, role: 'owner' as const });
const run = (ws: string, cfg: unknown, opts: Omit<Parameters<typeof runReportFor>[2], 'viewer'> & { viewer?: Parameters<typeof runReportFor>[2]['viewer'] } = {}) =>
  runReportFor(ws, reportConfigSchema.parse(cfg), { viewer: owner(ws), ...opts });

async function at(id: string, created: string, closed: string | null = null) {
  await getDb().prepare('UPDATE crm_tickets SET created_at = ?, closed_at = ? WHERE id = ?').run(created, closed, id);
}

async function setup(label: string) {
  const u = await makeUser(label);
  const ws = u.id;
  const [pipeline] = await ensureTicketPipelines(ws);
  const open = pipeline.stages.find((s) => s.kind === 'open')!;
  const closed = pipeline.stages.find((s) => s.kind === 'closed')!;
  const co = await createCompany(ws, { name: `Acme ${label}` });
  const ana = await createContact(ws, { firstName: 'Ana', email: `ana-${label}@client.test` });
  const beto = await createContact(ws, { firstName: 'Beto', email: `beto-${label}@client.test` });
  const urgent = await createTicket(ws, { name: 'Down', priority: 'urgent', source: 'email', companyId: co.id });
  const urgent2 = await createTicket(ws, { name: 'Slow', priority: 'urgent', source: 'phone', stageId: closed.id });
  const low = await createTicket(ws, { name: 'Question', priority: 'low', stageId: open.id });
  await addTicketContact(ws, urgent.id, ana.id);
  await addTicketContact(ws, urgent.id, beto.id);
  // Down: creado 10:00, respondido 12:00 (2 h), abierto. Slow: creado 08:00, cerrado 14:00 sin respuesta (6 h y 6 h).
  await at(urgent.id, '2026-12-01 10:00:00');
  await at(urgent2.id, '2026-12-01 08:00:00', '2026-12-01 14:00:00');
  await at(low.id, '2026-12-02 09:00:00');
  const call = await createActivity(ws, { type: 'call', direction: 'outbound', subject: 'Called', ticketId: urgent.id });
  const inbound = await createActivity(ws, { type: 'email', direction: 'inbound', subject: 'They wrote', ticketId: urgent.id });
  await getDb().prepare('UPDATE crm_activities SET created_at = ? WHERE id = ?').run('2026-12-01 12:00:00', call.id);
  // Un email entrante antes no es una respuesta.
  await getDb().prepare('UPDATE crm_activities SET created_at = ? WHERE id = ?').run('2026-12-01 10:30:00', inbound.id);
  return { ws, pipeline, open, closed, co, ana, beto, urgent, urgent2, low };
}

describe('reportes de tickets', () => {
  it('la fuente Tickets acepta contactos, empresa y deal, y la clave ticket.*', () => {
    expect(configObjectsValid(reportConfigSchema.parse({ source: 'tickets', objects: ['contact', 'company', 'deal'] }))).toBe(true);
    expect(configObjectsValid(reportConfigSchema.parse({ source: 'contacts', columns: ['ticket.name'] }))).toBe(false);
    expect(reportConfigSchema.safeParse({ source: 'tickets', columns: ['ticket.hoursToClose'] }).success).toBe(true);
  });

  it('tabla de registros con prioridad, abierto y los tiempos hasta la respuesta y el cierre', async () => {
    const s = await setup('trep-rows');
    const res = (await run(s.ws, {
      source: 'tickets',
      columns: ['ticket.name', 'ticket.priority', 'ticket.open', 'ticket.hoursToFirstResponse', 'ticket.hoursToClose', 'ticket.stage'],
    })) as ReportRecordsResult;
    expect(res.kind).toBe('records');
    const byName = new Map(res.rows.map((r) => [r.cells[0], r]));
    expect(byName.get('Down')!.cells.slice(1, 5)).toEqual(['urgent', 1, 2, null]);
    expect(byName.get('Slow')!.cells.slice(1, 5)).toEqual(['urgent', 0, 6, 6]);
    expect(byName.get('Question')!.cells.slice(1, 5)).toEqual(['low', 1, null, null]);
    expect(byName.get('Down')!.href).toBe(`/app/crm/tickets/${s.urgent.id}`);
    expect(res.labels[`ticketStage:${s.open.id}`]).toBe(s.open.name);
  });

  it('agrupa por prioridad con el promedio de horas hasta la primera respuesta, y por etapa con su nombre', async () => {
    const s = await setup('trep-agg');
    const avg = (await run(s.ws, {
      source: 'tickets',
      dimensions: [{ field: 'ticket.priority' }],
      metric: { agg: 'avg', field: 'ticket.hoursToFirstResponse' },
      viz: 'bar',
      sort: 'label',
    })) as ReportAggregateResult;
    expect(avg.rows).toEqual([
      { keys: ['low'], value: 0 },
      { keys: ['urgent'], value: 4 },
    ]);
    const byStage = (await run(s.ws, { source: 'tickets', dimensions: [{ field: 'ticket.stage' }], viz: 'bar' })) as ReportAggregateResult;
    expect(byStage.rows.find((r) => r.keys[0] === s.closed.id)?.value).toBe(1);
    expect(byStage.labels[`ticketStage:${s.closed.id}`]).toBe(s.closed.name);
    const byPipeline = (await run(s.ws, { source: 'tickets', dimensions: [{ field: 'ticket.pipeline' }], viz: 'pie' })) as ReportAggregateResult;
    expect(byPipeline.rows).toEqual([{ keys: [s.pipeline.id], value: 3 }]);
    expect(byPipeline.labels[`ticketPipeline:${s.pipeline.id}`]).toBe(s.pipeline.name);
    // Filtros: abiertos, por fuente y por fecha de creación.
    const openCount = (await run(s.ws, { source: 'tickets', filters: [{ f: 'ticket.open', o: 'is', v: '1' }], viz: 'kpi' })) as ReportAggregateResult;
    expect(openCount.total).toBe(2);
    const phone = (await run(s.ws, { source: 'tickets', filters: [{ f: 'ticket.source', o: 'is', v: 'phone' }], viz: 'kpi' })) as ReportAggregateResult;
    expect(phone.total).toBe(1);
    const dec2 = (await run(s.ws, { source: 'tickets', filters: [{ f: 'ticket.created', o: 'after', v: '2026-12-01' }], viz: 'kpi' })) as ReportAggregateResult;
    expect(dec2.total).toBe(1);
  });

  it('asociados: cuenta cada ticket una vez aunque tenga dos contactos, y agrupa por empresa principal', async () => {
    const s = await setup('trep-assoc');
    const byContact = (await run(s.ws, {
      source: 'tickets',
      objects: ['contact'],
      dimensions: [{ field: 'contact.name' }],
      viz: 'bar',
      sort: 'label',
    })) as ReportAggregateResult;
    expect(byContact.rows).toEqual([
      { keys: [null], value: 2 },
      { keys: ['Ana'], value: 1 },
      { keys: ['Beto'], value: 1 },
    ]);
    expect(byContact.total).toBe(3);
    const byCompany = (await run(s.ws, { source: 'tickets', dimensions: [{ field: 'company.name' }], viz: 'bar', sort: 'label' })) as ReportAggregateResult;
    expect(byCompany.rows).toEqual([
      { keys: [null], value: 2 },
      { keys: [s.co.name], value: 1 },
    ]);
    // La tarjeta de reporte en la ficha de un contacto: solo sus tickets.
    const forAna = (await run(s.ws, { source: 'tickets', viz: 'kpi' }, { record: { object: 'contact', id: s.beto.id } })) as ReportAggregateResult;
    expect(forAna.total).toBe(1);
  });

  it('visibilidad: quien ve solo lo suyo no cuenta tickets de otros', async () => {
    const s = await setup('trep-scope');
    const other = await makeUser('trep-scope-other');
    const mine = (await run(s.ws, { source: 'tickets', viz: 'kpi' }, { scope: makeScope([other.id]) })) as ReportAggregateResult;
    expect(mine.total).toBe(0);
    await getDb().prepare('UPDATE crm_tickets SET owner_id = ? WHERE id = ?').run(other.id, s.low.id);
    const again = (await run(s.ws, { source: 'tickets', viz: 'kpi' }, { scope: makeScope([other.id]) })) as ReportAggregateResult;
    expect(again.total).toBe(1);
  });

  it('campos propios de tickets: se usan, y uno oculto para la persona no existe', async () => {
    const s = await setup('trep-custom');
    const f = await createCustomField(s.ws, { entity: 'tickets', name: 'area', label: 'Area', type: 'select', options: ['Billing', 'Tech'] });
    await getDb().prepare(`UPDATE crm_tickets SET custom = json_set(custom, '$.area', 'Tech') WHERE id = ?`).run(s.urgent.id);
    const res = (await run(s.ws, { source: 'tickets', dimensions: [{ field: 'ticket.custom:area' }], viz: 'bar', sort: 'label' })) as ReportAggregateResult;
    expect(res.rows).toEqual([
      { keys: [null], value: 2 },
      { keys: ['Tech'], value: 1 },
    ]);
    expect((await builderCustomFields(owner(s.ws))).map((x) => x.key)).toContain('ticket.custom:area');

    await setFieldPermissions(s.ws, f.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const member = await makeUser('trep-custom-member');
    const viewer = { workspaceId: s.ws, personId: member.id, role: 'member' as const };
    await expect(run(s.ws, { source: 'tickets', filters: [{ f: 'ticket.custom:area', o: 'is', v: 'Tech' }] }, { viewer })).rejects.toBeInstanceOf(ReportError);
    expect((await builderCustomFields(viewer)).map((x) => x.key)).not.toContain('ticket.custom:area');
  });

  it('el detalle de una barra lista los tickets con su etapa, y pasa a sus contactos', async () => {
    const s = await setup('trep-drill');
    const cfg = reportConfigSchema.parse({ source: 'tickets', objects: ['contact'], dimensions: [{ field: 'ticket.priority' }], viz: 'bar' });
    const drill = await drillReport(s.ws, cfg, ['urgent'], { viewer: owner(s.ws) });
    expect(drill.object).toBe('ticket');
    expect(drill.objects).toEqual(['ticket', 'contact']);
    expect(drill.rows.map((r) => r.name).sort()).toEqual(['Down', 'Slow']);
    expect(drill.rows.find((r) => r.name === 'Slow')?.status).toBe(s.closed.name);
    const contacts = await drillReport(s.ws, cfg, ['urgent'], { viewer: owner(s.ws), object: 'contact' });
    expect(contacts.rows.map((r) => r.id).sort()).toEqual([s.ana.id, s.beto.id].sort());
  });
});
