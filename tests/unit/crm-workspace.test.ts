/** Espacio de ventas (lib/crm-workspace.ts): el feed de aperturas y clicks por persona, con el alcance de quien mira. */
import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { makeScope } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { clickedHost, feedSince, listBuyerActivity } from '@/lib/crm-workspace';
import { makeUser } from './helpers';

const NOW = new Date('2026-12-16T15:00:00Z');
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);

async function email(workspaceId: string, contactId: string, personId: string | null, subject: string) {
  const id = crypto.randomUUID();
  await getDb()
    .prepare('INSERT INTO crm_emails (id, user_id, contact_id, gmail_id, direction, subject, person_id, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, workspaceId, contactId, `g-${id}`, 'out', subject, personId, ago(48));
  return id;
}

async function hit(workspaceId: string, emailId: string, kind: 'open' | 'click', hoursAgo: number, url = '') {
  await getDb()
    .prepare('INSERT INTO crm_email_events (id, user_id, email_id, kind, url, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), workspaceId, emailId, kind, url, 'Mozilla/5.0', ago(hoursAgo));
}

async function workspace(tag: string) {
  const owner = await makeUser(`ws-${tag}-own`);
  const rep = await makeUser(`ws-${tag}-rep`);
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, rep.id, 'member');
  const repContact = await createContact(owner.id, { firstName: 'Rita', lastName: tag, email: `rita@${tag}.test`, ownerId: rep.id });
  const ownerContact = await createContact(owner.id, { firstName: 'Omar', lastName: tag, email: `omar@${tag}.test`, ownerId: owner.id });
  const noOwner = await createContact(owner.id, { firstName: 'Nora', lastName: tag, email: `nora@${tag}.test` });
  await getDb().prepare('UPDATE crm_contacts SET owner_id = NULL WHERE id = ?').run(noOwner.id);
  return { owner, rep, repContact, ownerContact, noOwner };
}

describe('listBuyerActivity', () => {
  it('trae las aperturas y clicks de los emails de la persona, del más nuevo al más viejo', async () => {
    const w = await workspace('a');
    const toRep = await email(w.owner.id, w.repContact.id, w.owner.id, 'Proposal');
    const toOwner = await email(w.owner.id, w.ownerContact.id, w.owner.id, 'Pricing');
    await hit(w.owner.id, toRep, 'open', 30);
    await hit(w.owner.id, toRep, 'click', 2, 'https://www.acme.test/pricing?x=1');
    await hit(w.owner.id, toOwner, 'open', 1);

    // El contacto es del vendedor: su feed tiene los dos eventos aunque el email lo mandó otra persona.
    const rep = await listBuyerActivity(w.owner.id, { ownerId: w.rep.id, ownerScope: null, now: NOW });
    expect(rep.total).toBe(2);
    expect(rep.rows.map((r) => [r.kind, r.subject, r.contact_name])).toEqual([
      ['click', 'Proposal', 'Rita a'],
      ['open', 'Proposal', 'Rita a'],
    ]);
    expect(rep.rows[0].url).toBe('https://www.acme.test/pricing?x=1');

    const owner = await listBuyerActivity(w.owner.id, { ownerId: w.owner.id, ownerScope: null, now: NOW });
    expect(owner.rows.map((r) => r.subject)).toEqual(['Pricing']);

    // Sin persona: todo el workspace.
    expect((await listBuyerActivity(w.owner.id, { ownerId: null, ownerScope: null, now: NOW })).total).toBe(3);
  });

  it('un contacto sin owner cuenta para quien mandó el email', async () => {
    const w = await workspace('b');
    const sent = await email(w.owner.id, w.noOwner.id, w.rep.id, 'Intro');
    await hit(w.owner.id, sent, 'open', 3);
    expect((await listBuyerActivity(w.owner.id, { ownerId: w.rep.id, ownerScope: null, now: NOW })).total).toBe(1);
    expect((await listBuyerActivity(w.owner.id, { ownerId: w.owner.id, ownerScope: null, now: NOW })).total).toBe(0);
  });

  it('deja afuera lo de hace más de 7 días y lo de otro workspace', async () => {
    const w = await workspace('c');
    const other = await workspace('c2');
    const sent = await email(w.owner.id, w.repContact.id, w.rep.id, 'Old');
    await hit(w.owner.id, sent, 'open', 24 * 8);
    await hit(w.owner.id, sent, 'open', 24 * 6);
    const foreign = await email(other.owner.id, other.repContact.id, other.rep.id, 'Theirs');
    await hit(other.owner.id, foreign, 'open', 1);
    const res = await listBuyerActivity(w.owner.id, { ownerId: null, ownerScope: null, now: NOW });
    expect(res.total).toBe(1);
    expect(res.rows.map((r) => r.subject)).toEqual(['Old']);
  });

  it('con alcance restringido no trae contactos que la persona no ve', async () => {
    const w = await workspace('d');
    const toOwner = await email(w.owner.id, w.ownerContact.id, w.owner.id, 'Hidden');
    const toRep = await email(w.owner.id, w.repContact.id, w.rep.id, 'Visible');
    await hit(w.owner.id, toOwner, 'open', 1);
    await hit(w.owner.id, toRep, 'open', 1);
    const scoped = await listBuyerActivity(w.owner.id, { ownerId: null, ownerScope: makeScope([w.rep.id]), now: NOW });
    expect(scoped.rows.map((r) => r.subject)).toEqual(['Visible']);
    expect(scoped.total).toBe(1);
    // Mirar el día de otra persona no saltea el alcance propio.
    expect((await listBuyerActivity(w.owner.id, { ownerId: w.owner.id, ownerScope: makeScope([w.rep.id]), now: NOW })).total).toBe(0);
  });
});

describe('formularios y documentos en el feed', () => {
  it('un formulario enviado cuenta para el owner del contacto y un documento abierto para quien lo compartió', async () => {
    const w = await workspace('f');
    const db = getDb();
    const formId = crypto.randomUUID();
    await db.prepare('INSERT INTO crm_forms (id, user_id, name, token) VALUES (?, ?, ?, ?)').run(formId, w.owner.id, 'Demo request', `tok-${formId}`);
    await db
      .prepare('INSERT INTO crm_form_submissions (id, form_id, user_id, contact_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), formId, w.owner.id, w.repContact.id, ago(5));
    const docId = crypto.randomUUID();
    const linkId = crypto.randomUUID();
    await db.prepare('INSERT INTO crm_documents (id, user_id, name, url) VALUES (?, ?, ?, ?)').run(docId, w.owner.id, 'Pricing deck', 'https://files.test/deck.pdf');
    await db
      .prepare('INSERT INTO crm_document_links (id, user_id, document_id, contact_id, token, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(linkId, w.owner.id, docId, w.noOwner.id, `tok-${linkId}`, w.rep.id);
    await db.prepare('INSERT INTO crm_document_views (id, link_id, user_id, started_at) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), linkId, w.owner.id, ago(4));
    // Un formulario sin contacto no entra (no hay a quién mostrar).
    await db
      .prepare('INSERT INTO crm_form_submissions (id, form_id, user_id, contact_id, created_at) VALUES (?, ?, ?, NULL, ?)')
      .run(crypto.randomUUID(), formId, w.owner.id, ago(2));

    const rep = await listBuyerActivity(w.owner.id, { ownerId: w.rep.id, ownerScope: null, now: NOW });
    expect(rep.rows.map((r) => [r.kind, r.subject, r.contact_name])).toEqual([
      ['document', 'Pricing deck', 'Nora f'],
      ['form', 'Demo request', 'Rita f'],
    ]);
    expect(rep.total).toBe(2);
    expect((await listBuyerActivity(w.owner.id, { ownerId: w.owner.id, ownerScope: null, now: NOW })).total).toBe(0);
  });
});

describe('leads abiertos por última actividad', () => {
  it('ordenar por última actividad no choca con la columna de contactos y empresas', async () => {
    const w = await workspace('e');
    const { createLead, listLeads } = await import('@/lib/crm-leads');
    const quiet = await createLead(w.owner.id, { name: 'Quiet', ownerId: w.rep.id, contactId: w.repContact.id });
    const busy = await createLead(w.owner.id, { name: 'Busy', ownerId: w.rep.id, contactId: w.repContact.id });
    await getDb()
      .prepare("INSERT INTO crm_activities (id, user_id, type, subject, lead_id, created_at) VALUES (?, ?, 'note', 'n', ?, ?)")
      .run(crypto.randomUUID(), w.owner.id, busy.id, ago(1));
    const res = await listLeads(w.owner.id, { owner: w.rep.id, sort: 'last_activity' });
    expect(res.rows.map((r) => r.id)).toEqual([busy.id, quiet.id]);
  });
});

describe('ayudas', () => {
  it('feedSince va 7 días atrás en el formato de la base', () => {
    expect(feedSince(NOW)).toBe('2026-12-09 15:00:00');
  });
  it('clickedHost muestra el host sin www y tolera un link roto', () => {
    expect(clickedHost('https://www.acme.test/pricing')).toBe('acme.test');
    expect(clickedHost('not a url')).toBe('not a url');
  });
});
