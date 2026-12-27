import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { getContact, likePattern, listContacts } from '@/lib/send/contacts';
import type { SendActor } from '@/lib/send/types';
import { makeUser } from './helpers';

let seq = 0;
const id = (p: string) => `${p}_${Date.now().toString(36)}_${++seq}`;

async function doc(ws: string, owner: string, title: string, sharing: 'private' | 'workspace' = 'private', deleted = false) {
  const db = getDb();
  const d = id('sd');
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO send_documents (id, workspace_id, owner_id, title, sharing, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(d, ws, owner, title, sharing, now, now, deleted ? now : null);
  const l = id('sl');
  await db.prepare('INSERT INTO send_links (id, workspace_id, document_id, created_by, name, token_hash, token_sealed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(l, ws, d, owner, `Link ${title}`, id('h'), 'x', now, now);
  return { doc: d, link: l };
}

async function visit(ws: string, target: { doc: string; link: string }, email: string | null, at: string, extra: { seconds?: number; seen?: number; total?: number; verified?: number; downloads?: number } = {}) {
  await getDb()
    .prepare(
      `INSERT INTO send_visits (id, workspace_id, link_id, session_id, document_id, version_id, email, email_verified, started_at, last_ping_at, seconds, pages_seen, page_total, downloads, device, country, city)
       VALUES (?, ?, ?, ?, ?, 'sv1', ?, ?, ?, ?, ?, ?, ?, ?, 'desktop', 'AR', 'Rosario')`,
    )
    .run(id('vis'), ws, target.link, id('ss'), target.doc, email, extra.verified ?? 0, at, at, extra.seconds ?? 10, extra.seen ?? 1, extra.total ?? 4, extra.downloads ?? 0);
}

async function setup() {
  const owner = await makeUser('send-contacts');
  const ws = owner.id;
  const admin: SendActor = { ws, person: ws, admin: true, email: owner.email ?? '', name: 'Owner' };
  const member: SendActor = { ws, person: 'member-1', admin: false, email: 'm@test.local', name: 'Member' };
  const deck = await doc(ws, ws, 'Series A deck', 'workspace');
  const memo = await doc(ws, ws, 'Board memo');
  const gone = await doc(ws, ws, 'Old pricing', 'workspace', true);
  await visit(ws, deck, 'ana@acme.com', '2026-12-20T10:00:00.000Z', { seconds: 60, seen: 2, total: 4, verified: 1 });
  await visit(ws, memo, 'ana@acme.com', '2026-12-22T10:00:00.000Z', { seconds: 30, seen: 4, total: 4, downloads: 1 });
  await visit(ws, deck, 'ana@acme.com', '2026-12-23T10:00:00.000Z', { seconds: 15, seen: 1, total: 4 });
  await visit(ws, memo, 'bo@rival.com', '2026-12-24T10:00:00.000Z');
  await visit(ws, deck, null, '2026-12-25T10:00:00.000Z');
  await visit(ws, gone, 'cy@old.com', '2026-12-25T11:00:00.000Z');
  return { ws, admin, member, deck, memo };
}

describe('Send: contactos', () => {
  it('lista un contacto por email en todos los documentos, el más reciente primero, sin anónimos ni borrados', async () => {
    const { admin } = await setup();
    const list = await listContacts(admin);
    expect(list.map((c) => c.email)).toEqual(['bo@rival.com', 'ana@acme.com']);
    const ana = list.find((c) => c.email === 'ana@acme.com')!;
    expect(ana).toMatchObject({ visits: 3, documents: 2, seconds: 105, verified: true, lastVisitAt: '2026-12-23T10:00:00.000Z', lastDocumentTitle: 'Series A deck' });
  });

  it('una persona sin admin solo ve visitas a documentos suyos o compartidos', async () => {
    const { member } = await setup();
    const list = await listContacts(member);
    // bo@rival.com solo abrió el memo privado del dueño.
    expect(list.map((c) => c.email)).toEqual(['ana@acme.com']);
    expect(list[0]).toMatchObject({ visits: 2, documents: 1, seconds: 75 });
    expect(await getContact(member, 'bo@rival.com')).toBeNull();
    const ana = await getContact(member, 'ana@acme.com');
    expect(ana?.documents.map((d) => d.title)).toEqual(['Series A deck']);
  });

  it('busca por parte del email, con comodines tomados literal', async () => {
    const { admin } = await setup();
    expect((await listContacts(admin, { q: 'ACME' })).map((c) => c.email)).toEqual(['ana@acme.com']);
    expect(await listContacts(admin, { q: '%' })).toEqual([]);
    expect(likePattern(' a_b%c ')).toBe('%a\\_b\\%c%');
  });

  it('la ficha suma documentos y visitas, y normaliza el email', async () => {
    const { admin, deck } = await setup();
    const c = await getContact(admin, '  ANA@acme.com ');
    expect(c).not.toBeNull();
    expect(c).toMatchObject({ email: 'ana@acme.com', visits: 3, seconds: 105, downloads: 1, verified: true, firstVisitAt: '2026-12-20T10:00:00.000Z', lastVisitAt: '2026-12-23T10:00:00.000Z', crmContactId: null });
    expect(c!.documents.map((d) => [d.title, d.visits, d.bestCompletion])).toEqual([
      ['Series A deck', 2, 50],
      ['Board memo', 1, 100],
    ]);
    expect(c!.recent.map((v) => v.startedAt)).toEqual(['2026-12-23T10:00:00.000Z', '2026-12-22T10:00:00.000Z', '2026-12-20T10:00:00.000Z']);
    expect(c!.recent[0]).toMatchObject({ documentId: deck.doc, linkName: 'Link Series A deck', completion: 25, device: 'desktop', place: 'Rosario, AR' });
  });

  it('otro workspace no ve los contactos', async () => {
    await setup();
    const other = await makeUser('send-contacts-other');
    const actor: SendActor = { ws: other.id, person: other.id, admin: true, email: other.email ?? '', name: 'Other' };
    expect(await listContacts(actor)).toEqual([]);
    expect(await getContact(actor, 'ana@acme.com')).toBeNull();
    expect(await getContact(actor, 'not an email')).toBeNull();
  });
});
