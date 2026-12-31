import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import type { ParsedGmailMessage } from '@/lib/gmail';
import {
  getNeverLog,
  getNeverLogFor,
  getPersonalNeverLog,
  isNeverLogged,
  neverLogFilter,
  normalizeNeverLog,
  parseNeverLogEntry,
  setNeverLog,
  setPersonalNeverLog,
} from '@/lib/crm-email-never-log';
import { storeGmailMessage } from '@/lib/crm-email-sync';
import { logExtensionEmail, trackExtensionEmail } from '@/lib/crm-extension';
import { makeUser } from './helpers';

describe('lista "Nunca registrar": entradas', () => {
  it('acepta direcciones y dominios en sus formas habituales', () => {
    expect(parseNeverLogEntry('  Ana@Cliente.COM ')).toBe('ana@cliente.com');
    expect(parseNeverLogEntry('cliente.com')).toBe('cliente.com');
    expect(parseNeverLogEntry('@cliente.com')).toBe('cliente.com');
    expect(parseNeverLogEntry('*@Cliente.com')).toBe('cliente.com');
    expect(parseNeverLogEntry('mail.cliente.co.uk')).toBe('mail.cliente.co.uk');
  });

  it('rechaza lo que no es dirección ni dominio', () => {
    for (const bad of ['cliente', 'ana@', '@', 'ana@cliente', 'a b@c.com', 'http://cliente.com', '-x.com', '*.cliente.com']) {
      expect(parseNeverLogEntry(bad), bad).toBeNull();
    }
  });

  it('normaliza: sin vacíos ni repetidos, y junta las inválidas', () => {
    expect(normalizeNeverLog(['cliente.com', '', '*@CLIENTE.com', 'ana@otro.com', 'nada', '  '])).toEqual({
      entries: ['cliente.com', 'ana@otro.com'],
      invalid: ['nada'],
    });
  });
});

describe('lista "Nunca registrar": la regla', () => {
  const list = ['cliente.com', 'ana@otro.com'];

  it('una dirección coincide por sí misma o por su dominio exacto', () => {
    expect(isNeverLogged('pedro@cliente.com', list)).toBe(true);
    expect(isNeverLogged('PEDRO@Cliente.com', list)).toBe(true);
    expect(isNeverLogged('ana@otro.com', list)).toBe(true);
    expect(isNeverLogged('beto@otro.com', list)).toBe(false);
    // El dominio no cubre subdominios ni dominios que terminan igual.
    expect(isNeverLogged('x@ventas.cliente.com', list)).toBe(false);
    expect(isNeverLogged('x@micliente.com', list)).toBe(false);
    expect(isNeverLogged('x@cliente.com', [])).toBe(false);
  });

  it('saca a los de la lista y registra para el resto', () => {
    expect(neverLogFilter({ from: 'yo@mio.com', outbound: true, participants: ['pedro@cliente.com', 'beto@otro.com'] }, list)).toEqual([
      'beto@otro.com',
    ]);
  });

  it('no registra si todos los destinatarios externos están en la lista', () => {
    expect(neverLogFilter({ from: 'yo@mio.com', outbound: true, participants: ['pedro@cliente.com', 'ana@otro.com'] }, list)).toBeNull();
  });

  it('no registra un recibido cuyo remitente está en la lista, aunque haya otros contactos', () => {
    expect(
      neverLogFilter({ from: 'pedro@cliente.com', outbound: false, participants: ['pedro@cliente.com', 'beto@otro.com'] }, list),
    ).toBeNull();
  });

  it('sin participantes externos no es cosa de la lista', () => {
    expect(neverLogFilter({ from: 'yo@mio.com', outbound: true, participants: [] }, list)).toEqual([]);
  });

  it('sin lista deja todo como estaba', () => {
    expect(neverLogFilter({ from: 'pedro@cliente.com', outbound: false, participants: ['pedro@cliente.com'] }, [])).toEqual([
      'pedro@cliente.com',
    ]);
  });
});

function gmailMsg(over: Partial<ParsedGmailMessage>): ParsedGmailMessage {
  return {
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 16),
    threadId: `t-${crypto.randomUUID().slice(0, 8)}`,
    labelIds: ['INBOX'],
    subject: 'Hola',
    from: '',
    to: '',
    cc: '',
    messageId: `<${crypto.randomUUID()}@x>`,
    inReplyTo: '',
    references: '',
    snippet: 'hola',
    text: 'hola',
    html: '',
    internalDate: new Date('2026-01-01T00:00:00Z').toISOString(),
    ...over,
  };
}

async function emailContacts(userId: string, gmailId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare(
      'SELECT ec.contact_id FROM crm_email_contacts ec JOIN crm_emails e ON e.id = ec.email_id WHERE e.user_id = ? AND e.gmail_id = ? ORDER BY ec.contact_id',
    )
    .all(userId, gmailId)) as Array<{ contact_id: string }>;
  return rows.map((r) => r.contact_id);
}

describe('lista "Nunca registrar" al registrar emails', () => {
  it('se guarda por workspace, normalizada', async () => {
    const a = await makeUser('nl');
    const b = await makeUser('nl');
    expect(await getNeverLog(a.id)).toEqual([]);
    await setNeverLog(a.id, ['cliente.com']);
    expect(await getNeverLog(a.id)).toEqual(['cliente.com']);
    expect(await getNeverLog(b.id)).toEqual([]);
  });

  it('sync de Gmail/Outlook: saltea al de la lista y registra para el resto', async () => {
    const ws = await makeUser('nl');
    const mailbox = 'yo@mio.test';
    const listed = await createContact(ws.id, { firstName: 'Listado', email: 'pedro@cliente.test' });
    const other = await createContact(ws.id, { firstName: 'Otro', email: 'beto@otro.test' });
    await setNeverLog(ws.id, ['cliente.test']);

    // Saliente a los dos: queda solo en el que no está en la lista.
    const both = gmailMsg({ from: mailbox, to: 'pedro@cliente.test, beto@otro.test', labelIds: ['SENT'] });
    expect(await storeGmailMessage(ws.id, ws.id, mailbox, both)).toBe(true);
    expect(await emailContacts(ws.id, both.id)).toEqual([other.id]);

    // Saliente solo al de la lista: no se guarda.
    const onlyListed = gmailMsg({ from: mailbox, to: 'pedro@cliente.test', labelIds: ['SENT'] });
    expect(await storeGmailMessage(ws.id, ws.id, mailbox, onlyListed, new Date(), 'outlook')).toBe(false);
    expect(await emailContacts(ws.id, onlyListed.id)).toEqual([]);

    // Recibido del de la lista con copia al otro: no se guarda.
    const fromListed = gmailMsg({ from: 'Pedro <pedro@cliente.test>', to: mailbox, cc: 'beto@otro.test' });
    expect(await storeGmailMessage(ws.id, ws.id, mailbox, fromListed)).toBe(false);

    // Sin lista, el mismo email se guarda para los dos.
    await setNeverLog(ws.id, []);
    const again = gmailMsg({ from: mailbox, to: 'pedro@cliente.test, beto@otro.test', labelIds: ['SENT'] });
    expect(await storeGmailMessage(ws.id, ws.id, mailbox, again)).toBe(true);
    expect(await emailContacts(ws.id, again.id)).toEqual([listed.id, other.id].sort());
  });

  it('extensión: "Registrar" y "Registrar y trackear" respetan la lista', async () => {
    const ws = await makeUser('nl');
    const actor = { workspaceId: ws.id, personId: ws.id, scope: undefined };
    await createContact(ws.id, { firstName: 'Listada', email: 'ana@cliente.test' });
    const other = await createContact(ws.id, { firstName: 'Otra', email: 'eva@otro.test' });
    await setNeverLog(ws.id, ['ana@cliente.test']);

    const logged = await logExtensionEmail(actor, { messageId: '18c2f0a1b2c3d4f1', from: 'Ana <ana@cliente.test>', to: ws.email, cc: 'eva@otro.test' });
    expect(logged).toEqual({ ok: false, error: 'never_log' });

    const sent = await logExtensionEmail(actor, { messageId: '18c2f0a1b2c3d4f2', from: ws.email, to: 'ana@cliente.test, eva@otro.test' });
    expect(sent.ok && sent.contactIds).toEqual([other.id]);

    expect(await trackExtensionEmail(actor, { to: 'ana@cliente.test' })).toEqual({ ok: false, error: 'never_log' });
    const tracked = await trackExtensionEmail(actor, { to: 'ana@cliente.test', cc: 'eva@otro.test' });
    expect(tracked.ok && tracked.contactIds).toEqual([other.id]);
    expect(tracked.ok && tracked.createdContact).toBe(false);
    // Sin destinatarios sigue siendo "falta destinatario", no la lista.
    expect(await trackExtensionEmail(actor, { to: ws.email })).toEqual({ ok: false, error: 'missing_recipient' });
  });
});

describe('lista "Nunca registrar" personal', () => {
  it('se guarda por persona y workspace, y se suma a la del workspace solo para esa persona', async () => {
    const ws = await makeUser('nl');
    const ana = await makeUser('nl');
    const beto = await makeUser('nl');
    const other = await makeUser('nl');
    expect(await getPersonalNeverLog(ws.id, ana.id)).toEqual([]);
    await setNeverLog(ws.id, ['cliente.test']);
    await setPersonalNeverLog(ws.id, ana.id, ['amigo.test', 'cliente.test']);
    expect(await getPersonalNeverLog(ws.id, ana.id)).toEqual(['amigo.test', 'cliente.test']);
    // Otra persona y otro workspace no la ven.
    expect(await getPersonalNeverLog(ws.id, beto.id)).toEqual([]);
    expect(await getPersonalNeverLog(other.id, ana.id)).toEqual([]);
    // Unión sin repetidos para Ana; Beto tiene solo la del workspace.
    expect(await getNeverLogFor(ws.id, ana.id)).toEqual(['cliente.test', 'amigo.test']);
    expect(await getNeverLogFor(ws.id, beto.id)).toEqual(['cliente.test']);
    // Se reemplaza entera.
    await setPersonalNeverLog(ws.id, ana.id, []);
    expect(await getNeverLogFor(ws.id, ana.id)).toEqual(['cliente.test']);
  });

  it('sync de Gmail/Outlook: el buzón de la persona saltea su lista; el de otra persona no', async () => {
    const ws = await makeUser('nl');
    const ana = await makeUser('nl');
    const beto = await makeUser('nl');
    const friend = await createContact(ws.id, { firstName: 'Amiga', email: 'eva@amigo.test' });
    await setPersonalNeverLog(ws.id, ana.id, ['amigo.test']);

    const fromAna = gmailMsg({ from: 'ana@mio.test', to: 'eva@amigo.test', labelIds: ['SENT'] });
    expect(await storeGmailMessage(ws.id, ana.id, 'ana@mio.test', fromAna)).toBe(false);
    expect(await emailContacts(ws.id, fromAna.id)).toEqual([]);

    const fromBeto = gmailMsg({ from: 'beto@mio.test', to: 'eva@amigo.test', labelIds: ['SENT'] });
    expect(await storeGmailMessage(ws.id, beto.id, 'beto@mio.test', fromBeto)).toBe(true);
    expect(await emailContacts(ws.id, fromBeto.id)).toEqual([friend.id]);
  });

  it('extensión: respeta la lista personal de quien registra', async () => {
    const ws = await makeUser('nl');
    const ana = await makeUser('nl');
    await createContact(ws.id, { firstName: 'Amiga', email: 'eva@amigo.test' });
    await setPersonalNeverLog(ws.id, ana.id, ['eva@amigo.test']);
    const asAna = { workspaceId: ws.id, personId: ana.id, scope: undefined };
    expect(await trackExtensionEmail(asAna, { to: 'eva@amigo.test' })).toEqual({ ok: false, error: 'never_log' });
    const asOwner = { workspaceId: ws.id, personId: ws.id, scope: undefined };
    expect((await trackExtensionEmail(asOwner, { to: 'eva@amigo.test' })).ok).toBe(true);
  });
});
