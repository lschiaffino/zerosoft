/**
 * Inbox: la persona de un hilo de correo (el panel de al lado, como Superhuman). Sale de los correos de la bandeja:
 * empresa por el dominio, perfiles y teléfono de la firma de lo que te mandó, cuántos correos y los otros hilos.
 * El CRM del hilo sugiere los contactos con la misma dirección. Datos inventados.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createAccount } from '@/lib/inbox/core';
import { applyGmailThread } from '@/lib/inbox/gmail';
import { companyDomain, emailCompany, emailPerson, ownText, phonesIn, profileOf, profilesIn } from '@/lib/inbox/email-person';
import { inboxCrm } from '@/lib/inbox/crm';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const waRoute = await import('@/lib/routes/inbox/threads/[id]/wa/route');
const get = (id: string, q: string) => waRoute.GET(new Request(`http://x/api/inbox/threads/${id}/wa?${q}`), { params: Promise.resolve({ id }) });

afterEach(() => {
  session.user = null;
});

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

const mail = (thread: string, n: number, over: { from?: string; to?: string; text?: string; subject?: string; labels?: string[]; at?: string } = {}) => ({
  id: `${thread}-m${n}`,
  threadId: thread,
  labelIds: over.labels ?? ['INBOX'],
  subject: over.subject ?? 'Propuesta',
  from: over.from ?? 'Ana Demo <ana@acme.example>',
  to: over.to ?? 'yo@example.test',
  cc: '',
  messageId: `<${thread}-${n}@x>`,
  inReplyTo: '',
  references: '',
  snippet: '',
  text: over.text ?? 'Hola',
  html: '',
  internalDate: over.at ?? `2026-11-2${n}T10:00:00.000Z`,
});

const SIGNATURE = ['Hola, te paso la propuesta.', '', '--', 'Ana Demo | Acme', '+54 9 11 5555-0101', 'linkedin.com/in/ana-demo-ejemplo', 'https://x.com/anademo', 'Agenda: https://calendly.com/ana-demo/30min'].join('\n');

describe('Inbox: perfiles y teléfonos de la firma', () => {
  it('reconoce perfiles de personas y descarta links de compartir o de inicio', () => {
    expect(profileOf('https://www.linkedin.com/in/ana-demo/')).toEqual({ kind: 'linkedin', url: 'https://linkedin.com/in/ana-demo', handle: 'in/ana-demo' });
    expect(profileOf('ar.linkedin.com/company/acme-demo')?.url).toBe('https://linkedin.com/company/acme-demo');
    expect(profileOf('https://twitter.com/anademo')).toEqual({ kind: 'x', url: 'https://x.com/anademo', handle: '@anademo' });
    expect(profileOf('https://github.com/anademo')?.kind).toBe('github');
    expect(profileOf('https://www.youtube.com/@acmedemo')?.handle).toBe('@acmedemo');
    expect(profileOf('https://www.instagram.com/acme.demo')?.handle).toBe('@acme.demo');
    for (const bad of ['https://twitter.com/intent/tweet?text=hola', 'https://www.facebook.com/sharer/sharer.php?u=x', 'https://linkedin.com/feed', 'https://x.com/anademo/status/123', 'https://www.youtube.com/watch?v=abc', 'https://example.com/in/ana']) {
      expect(profileOf(bad)).toBeNull();
    }
  });

  it('lee la firma del texto propio, no de lo citado', () => {
    const body = `${SIGNATURE}\n\nEl lun, 23 nov 2026 a las 10:00, Otra <otra@example.test> escribió:\n> https://github.com/otra-persona\n> +44 20 7946 0000`;
    const own = ownText(body);
    expect(own).not.toContain('otra-persona');
    expect(profilesIn(own).map((p) => p.kind)).toEqual(['linkedin', 'x', 'calendly']);
    expect(phonesIn(own)).toEqual(['5491155550101']);
    // Sin "+" no se toma (un número de pedido); wa.me sí.
    expect(phonesIn('Pedido 4455667788\nFirma')).toEqual([]);
    expect(phonesIn('Escribime: https://wa.me/5491155550102')).toEqual(['5491155550102']);
  });

  it('la empresa por el dominio, salvo los correos gratis', () => {
    expect(companyDomain('ana@acme.example')).toBe('acme.example');
    expect(companyDomain('ana@Gmail.com')).toBe('');
    expect(companyDomain('ana@hotmail.com')).toBe('');
    expect(companyDomain('sin-arroba')).toBe('');
  });
});

describe('Inbox: la persona de un hilo de correo', () => {
  it('junta la firma, los correos de los dos lados y los otros hilos con esa dirección', async () => {
    const u = await makeUser('person');
    const a = await createAccount(u.id, { kind: 'gmail', provider: 'google', address: 'yo@example.test' });
    const main = await applyGmailThread(a, 'p-main', [
      mail('p-main', 1, { text: SIGNATURE }),
      mail('p-main', 2, { from: 'Yo <yo@example.test>', to: 'Ana Demo <ana@acme.example>', labels: ['SENT'], text: 'Gracias' }),
    ]);
    const older = await applyGmailThread(a, 'p-old', [mail('p-old', 0, { subject: 'Primera reunión', text: 'Nos vemos', at: '2026-10-01T10:00:00.000Z' })]);
    // Un hilo donde Ana escribe pero la persona del hilo es otra.
    const cc = await applyGmailThread(a, 'p-cc', [mail('p-cc', 3, { from: 'Beto Demo <beto@otra.example>', subject: 'Con Beto' }), mail('p-cc', 4, { from: 'ANA@acme.example', subject: 'Con Beto' })]);
    await applyGmailThread(a, 'p-other', [mail('p-other', 5, { from: 'Carla <carla@otra.example>', text: 'https://github.com/carla-demo' })]);

    const p = await emailPerson(u.id, main!.id);
    expect(p).toMatchObject({ name: 'Ana Demo', email: 'ana@acme.example', domain: 'acme.example', phones: ['5491155550101'], received: 3, sent: 1 });
    expect(p.profiles.map((x) => x.kind)).toEqual(['linkedin', 'x', 'calendly']);
    expect(p.threads.map((t) => t.id).sort()).toEqual([older!.id, cc!.id].sort());
    expect(p.threads.find((t) => t.id === older!.id)?.subject).toBe('Primera reunión');
    expect(p.threadCount).toBe(2);
    expect(p.firstAt).toBe('2026-10-01T10:00:00.000Z');
  });

  it('solo hilos de correo propios: de otra persona o de WhatsApp, 404', async () => {
    const u = await makeUser('person-own');
    const a = await createAccount(u.id, { kind: 'gmail', provider: 'google', address: 'yo2@example.test' });
    const t = await applyGmailThread(a, `own-${uniq()}`, [mail('own', 1)]);
    const other = await makeUser('person-other');
    await expect(emailPerson(other.id, t!.id)).rejects.toMatchObject({ status: 404 });
    const wa = await createAccount(u.id, { kind: 'whatsapp', provider: 'fake', label: 'Demo' });
    const waId = `th_${uniq()}`;
    await getDb()
      .prepare("INSERT INTO inbox_threads (id, owner_id, account_id, channel, kind, external_id, title, handle, created_at, updated_at) VALUES (?, ?, ?, 'whatsapp', 'dm', ?, 'X', '', datetime('now'), datetime('now'))")
      .run(waId, u.id, wa.id, `${uniq()}@s.whatsapp.net`);
    await expect(emailPerson(u.id, waId)).rejects.toMatchObject({ status: 404 });
  });

  it('su empresa sale del sitio del dominio (sin red con CRM_ENRICH_FAKE); un correo gratis no tiene', async () => {
    vi.stubEnv('CRM_ENRICH_FAKE', '1');
    try {
      const u = await makeUser('person-co');
      const a = await createAccount(u.id, { kind: 'gmail', provider: 'google', address: 'yo3@example.test' });
      const dom = `acme${uniq()}.example`;
      const t = await applyGmailThread(a, `co-${uniq()}`, [mail('co', 1, { from: `Ana <ana@${dom}>` })]);
      const co = await emailCompany(u.id, t!.id);
      expect(co).toMatchObject({ domain: dom, city: 'Austin', country: 'US' });
      expect(co!.description).toContain('builds tools for small teams');
      expect(co!.profiles.map((p) => p.kind).sort()).toEqual(['facebook', 'linkedin', 'x']);
      const free = await applyGmailThread(a, `free-${uniq()}`, [mail('free', 1, { from: 'Beto <beto@gmail.com>' })]);
      expect(await emailCompany(u.id, free!.id)).toBeNull();
      await expect(emailCompany((await makeUser('person-co-otra')).id, t!.id)).rejects.toMatchObject({ status: 404 });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('la ruta ?part=sender: sin sesión 401, de otro 404', async () => {
    const w = await workspaceWithMember('person-route');
    const a = await createAccount(w.member.id, { kind: 'gmail', provider: 'google', address: 'miembro@example.test' });
    const t = await applyGmailThread(a, `route-${uniq()}`, [mail('route', 1, { text: SIGNATURE })]);
    expect((await get(t!.id, 'part=sender')).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    const res = await get(t!.id, 'part=sender');
    expect(res.status).toBe(200);
    expect(((await res.json()) as { person: { email: string } }).person.email).toBe('ana@acme.example');
    for (const other of [asOwner(w.owner), asMember(w.owner, w.friend), asOwner(w.stranger)]) {
      session.user = other;
      expect((await get(t!.id, 'part=sender')).status).toBe(404);
    }
  });

  it('el CRM del hilo sugiere los contactos con la misma dirección', async () => {
    const w = await workspaceWithMember('person-crm');
    const ws = w.owner.id;
    const a = await createAccount(w.member.id, { kind: 'gmail', provider: 'google', address: 'm@example.test' });
    const addr = `ana-${uniq()}@acme.example`;
    const t = await applyGmailThread(a, `crm-${uniq()}`, [mail('crm', 1, { from: `Ana <${addr}>` })]);
    const id = `ct_${uniq()}`;
    await getDb()
      .prepare("INSERT INTO crm_contacts (id, user_id, first_name, last_name, email, owner_id, created_at, updated_at) VALUES (?, ?, 'Ana', 'Demo', ?, NULL, datetime('now'), datetime('now'))")
      .run(id, ws, addr.toUpperCase());
    const crm = (await inboxCrm(asMember(w.owner, w.member), w.member.id, t!.id))!;
    expect(crm.suggestions.map((s) => s.id)).toEqual([id]);
    expect(crm.suggestBy).toBe('email');
  });
});
