import { describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { getDb, upsertUser } from '@/lib/db';
import { createLink } from '@/lib/send/core';
import { cleanContactCard, cleanLinkedin, cleanPhone, getContactCard, initialsOf, saveContactCard, telHref, viewerContact } from '@/lib/send/contact-card';
import { openSendValue } from '@/lib/send/files';
import { SendError, type SendActor } from '@/lib/send/types';
import { createSession, resolveLink, viewerState } from '@/lib/send/viewer';
import migration from '@/lib/schema/migration-files/20270101_1334_send_contact_cards';
import { makeUser } from './helpers';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof SendError ? err.code : 'other';
  }
  return null;
};

describe('Send: tarjeta de contacto, reglas', () => {
  it('el teléfono acepta como lo escribe la gente y rechaza lo demás', () => {
    expect(cleanPhone('')).toBe('');
    expect(cleanPhone('  +54 9 (341) 555-0100 ')).toBe('+54 9 (341) 555-0100');
    expect(cleanPhone('415.555.0100')).toBe('415.555.0100');
    for (const bad of ['call me', '12', '+1 555 0100 ext 2', 'javascript:1', '1'.repeat(31)]) expect(code(() => cleanPhone(bad))).toBe('invalid_phone');
  });

  it('el href tel: lleva el + y los dígitos', () => {
    expect(telHref('+54 9 (341) 555-0100')).toBe('tel:+5493415550100');
    expect(telHref('415.555.0100')).toBe('tel:4155550100');
    expect(telHref('')).toBe('');
  });

  it('LinkedIn: solo perfiles de linkedin.com, siempre por https', () => {
    expect(cleanLinkedin('')).toBe('');
    expect(cleanLinkedin('linkedin.com/in/ana')).toBe('https://linkedin.com/in/ana');
    expect(cleanLinkedin('http://www.linkedin.com/in/ana/')).toBe('https://www.linkedin.com/in/ana/');
    expect(cleanLinkedin('https://ar.linkedin.com/in/ana')).toBe('https://ar.linkedin.com/in/ana');
    for (const bad of ['javascript:alert(1)', 'https://evil.com/linkedin.com', 'https://linkedin.com.evil.com/in/a', 'https://user@linkedin.com/in/a', 'ftp://linkedin.com/in/a', 'https://notlinkedin.com/in/a']) {
      expect(code(() => cleanLinkedin(bad))).toBe('invalid_linkedin');
    }
  });

  it('la frase tiene tope y los espacios se ordenan; apagada por defecto, el email sí', () => {
    expect(cleanContactCard({ tagline: '  Head   of sales ' })).toEqual({ enabled: false, tagline: 'Head of sales', phone: '', linkedinUrl: '', showEmail: true });
    expect(code(() => cleanContactCard({ tagline: 'x'.repeat(81) }))).toBe('invalid_tagline');
    expect(cleanContactCard({ enabled: true, showEmail: false })).toMatchObject({ enabled: true, showEmail: false });
  });

  it('iniciales del nombre, o del email sin dominio', () => {
    expect(initialsOf('Ana María Pérez')).toBe('AP');
    expect(initialsOf('ana')).toBe('A');
    expect(initialsOf('ana.perez@acme.com')).toBe('AP');
    expect(initialsOf('')).toBe('');
  });

  it('la migración crea la tabla y se puede correr dos veces', async () => {
    const client = createClient({ url: ':memory:' });
    await client.execute('CREATE TABLE users (id TEXT PRIMARY KEY)');
    await migration.up(client as unknown as Client);
    await migration.up(client as unknown as Client);
    await client.execute("INSERT INTO users (id) VALUES ('w')");
    await client.execute("INSERT INTO send_contact_cards (workspace_id, user_id, updated_at) VALUES ('w', 'u', 'now')");
    const row = (await client.execute('SELECT enabled, show_email, tagline FROM send_contact_cards')).rows[0];
    expect(row).toMatchObject({ enabled: 0, show_email: 1, tagline: '' });
  });
});

async function setup(label: string) {
  const owner = await makeUser(label);
  const actor: SendActor = { ws: owner.id, person: owner.id, admin: true, email: owner.email ?? '', name: 'Owner' };
  const docId = `sd_${label}_${Math.random().toString(36).slice(2, 8)}`;
  const ts = new Date().toISOString();
  await getDb()
    .prepare("INSERT INTO send_documents (id, workspace_id, owner_id, title, sharing, created_at, updated_at) VALUES (?, ?, ?, ?, 'private', ?, ?)")
    .run(docId, owner.id, owner.id, 'Pitch', ts, ts);
  return { owner, actor, docId };
}

async function openState(actor: SendActor, docId: string, rules: { requireEmail?: boolean } = {}) {
  const row = await createLink(actor, { documentId: docId }, { name: 'Investors', ...rules });
  const link = (await resolveLink(openSendValue(row.token_sealed)!))!;
  const { session } = await createSession(link);
  return viewerState(link, session);
}

describe('Send: tarjeta de contacto en la base y en el visor', () => {
  it('se guarda por persona y workspace, y se reemplaza', async () => {
    const { actor } = await setup('card-save');
    expect(await getContactCard(actor.ws, actor.person)).toMatchObject({ enabled: false, showEmail: true });
    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: true, tagline: 'Founder', phone: '+1 415 555 0100', linkedinUrl: 'linkedin.com/in/ana', showEmail: true }));
    expect(await getContactCard(actor.ws, actor.person)).toEqual({ enabled: true, tagline: 'Founder', phone: '+1 415 555 0100', linkedinUrl: 'https://linkedin.com/in/ana', showEmail: true });
    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: false, tagline: 'CEO' }));
    expect(await getContactCard(actor.ws, actor.person)).toMatchObject({ enabled: false, tagline: 'CEO', phone: '' });
    // Otro workspace de la misma persona no la ve.
    expect((await getContactCard('other-ws', actor.person)).enabled).toBe(false);
  });

  it('apagada, el visor no trae nada; prendida, nombre, datos y email según la persona', async () => {
    const { owner, actor, docId } = await setup('card-viewer');
    const off = await openState(actor, docId);
    expect(off).toMatchObject({ state: 'open', contact: null });

    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: true, tagline: 'Founder', phone: '+54 341 555-0100', linkedinUrl: 'linkedin.com/in/ana', showEmail: true }));
    const on = await openState(actor, docId);
    expect(on.state === 'open' && on.contact).toEqual({
      name: 'card-viewer',
      initials: 'CV',
      tagline: 'Founder',
      email: owner.email,
      phone: '+54 341 555-0100',
      phoneHref: 'tel:+543415550100',
      linkedinUrl: 'https://linkedin.com/in/ana',
      photoUrl: '',
    });

    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: true, showEmail: false }));
    const noMail = await openState(actor, docId);
    expect(noMail.state === 'open' && noMail.contact).toMatchObject({ email: '', phone: '', linkedinUrl: '' });
  });

  it('antes de pasar los pasos del link no sale la tarjeta', async () => {
    const { actor, docId } = await setup('card-gate');
    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: true, phone: '+1 415 555 0100' }));
    const gate = await openState(actor, docId, { requireEmail: true });
    expect(gate.state).toBe('gate');
    expect(JSON.stringify(gate)).not.toContain('555 0100');
  });

  it('la foto solo por https; una http no se manda', async () => {
    const { actor } = await setup('card-photo');
    await saveContactCard(actor.ws, actor.person, cleanContactCard({ enabled: true }));
    const u = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(actor.person)) as { email: string };
    await upsertUser({ id: actor.person, email: u.email, name: 'Ana Pérez', image: 'http://cdn.example.com/a.png' });
    expect(await viewerContact(actor.ws, actor.person)).toMatchObject({ name: 'Ana Pérez', initials: 'AP', photoUrl: '' });
    await upsertUser({ id: actor.person, email: u.email, name: 'Ana Pérez', image: 'https://cdn.example.com/a.png' });
    expect((await viewerContact(actor.ws, actor.person))?.photoUrl).toBe('https://cdn.example.com/a.png');
  });
});
