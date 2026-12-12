/**
 * CRM: direcciones BCC y de reenvío (lib/crm-bcc.ts y lib/crm-bcc-parse.ts).
 * La lectura de direcciones y de reenvíos, la dirección por persona (rotar),
 * BCC y reenvío registrados con autor, dedupe (reintento, Message-ID, sync de
 * Gmail), remitente que no es el dueño, desconocidos (crear o ignorar), lista
 * "Nunca registrar", contactos ocultos para la persona y el webhook con
 * CHAT_INBOUND_FAKE.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createContact } from '@/lib/crm';
import { addMember, createTeam, removeMember } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { setNeverLog } from '@/lib/crm-email-never-log';
import { listEmailThreads } from '@/lib/crm-email';
import { storeGmailMessage } from '@/lib/crm-email-sync';
import {
  getBccUnknown,
  getCrmBccAddress,
  parseCrmBccAddress,
  processCrmBccInbound,
  setBccUnknown,
  type CrmBccInboundEmail,
} from '@/lib/crm-bcc';
import { parseForwardDate, parseForwarded, splitAddresses, splitName, stripSubjectPrefixes } from '@/lib/crm-bcc-parse';
import { makeUser } from './helpers';

const events = vi.hoisted(() => ({ emitted: [] as string[] }));
vi.mock('@/lib/events', () => ({
  emitEvent: async (_ws: string, type: string) => void events.emitted.push(type),
  emitEventSoon: async (_ws: string, type: string) => void events.emitted.push(type),
}));

const inbound = await import('@/app/api/chat/inbound-email/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const envBefore = process.env.CHAT_INBOUND_DOMAIN;
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore;
  delete process.env.CHAT_INBOUND_FAKE;
});

describe('lectura (puro)', () => {
  it('splitAddresses: nombres, comillas con coma, sin nombre, repetidas', () => {
    expect(splitAddresses('Ana Perez <Ana@Example.com>, "Lopez, Juan" <juan@example.org>; bob@example.net, ana@example.com')).toEqual([
      { email: 'ana@example.com', name: 'Ana Perez' },
      { email: 'juan@example.org', name: 'Lopez, Juan' },
      { email: 'bob@example.net', name: '' },
    ]);
    expect(splitAddresses('not an address')).toEqual([]);
  });

  it('splitName y prefijos del asunto', () => {
    expect(splitName('Ana Maria Perez')).toEqual({ firstName: 'Ana', lastName: 'Maria Perez' });
    expect(splitName('')).toEqual({ firstName: '', lastName: '' });
    expect(stripSubjectPrefixes('Fwd: RE: Fw: Quote')).toBe('Quote');
    expect(stripSubjectPrefixes('RV: Enc: Propuesta')).toBe('Propuesta');
  });

  it('reenvío de Gmail (inglés)', () => {
    const text = [
      'FYI, see below',
      '',
      '---------- Forwarded message ---------',
      'From: Casey Sample <casey@customer.test>',
      'Date: Mon, Dec 7, 2026 at 10:00 AM',
      'Subject: Pricing question',
      'To: Owner <owner@acme.test>',
      'Cc: Dana <dana@customer.test>',
      '',
      'How much is the annual plan?',
    ].join('\n');
    const f = parseForwarded(text)!;
    expect(f.from).toEqual({ email: 'casey@customer.test', name: 'Casey Sample' });
    expect(f.to.map((a) => a.email)).toEqual(['owner@acme.test']);
    expect(f.cc.map((a) => a.email)).toEqual(['dana@customer.test']);
    expect(f.subject).toBe('Pricing question');
    expect(f.body).toBe('How much is the annual plan?');
    expect(f.date?.getUTCFullYear()).toBe(2026);
  });

  it('reenvío de Outlook (español) y de Apple Mail (portugués)', () => {
    const outlook = ['________________________________', 'De: Casey <casey@customer.test>', 'Enviado: lunes, 7 de diciembre de 2026 10:00', 'Para: owner@acme.test', 'Asunto: RE: Propuesta', '', 'Hola'].join('\r\n');
    const o = parseForwarded(outlook)!;
    expect(o.from.email).toBe('casey@customer.test');
    expect(o.subject).toBe('Propuesta');
    expect(o.date?.toISOString()).toBe('2026-12-07T10:00:00.000Z');
    expect(o.body).toBe('Hola');
    const apple = ['Início da mensagem encaminhada:', '', 'De: Casey <casey@customer.test>', 'Assunto: Pedido', 'Data: 7 de dezembro de 2026', 'Para: owner@acme.test', '', 'Olá'].join('\n');
    expect(parseForwarded(apple)?.subject).toBe('Pedido');
  });

  it('sin separador: un bloque De/Para vale; un "From:" suelto no', () => {
    expect(parseForwarded('From: Casey <casey@customer.test>\nTo: owner@acme.test\n\nBody')?.from.email).toBe('casey@customer.test');
    expect(parseForwarded('Hi team,\nFrom: tomorrow we start.\nThanks')).toBeNull();
    expect(parseForwarded('---------- Forwarded message ---------\nFrom: Casey\nSubject: x\n\nBody')).toBeNull();
  });

  it('parseForwardDate', () => {
    expect(parseForwardDate('Mon, Dec 7, 2026 at 10:00 AM')).not.toBeNull();
    expect(parseForwardDate('')).toBeNull();
  });

  it('parseCrmBccAddress: solo crm+ de nuestro dominio con token de 32', () => {
    const token = 'a'.repeat(32);
    expect(parseCrmBccAddress([`Log <crm+${token}@${DOMAIN}>`], DOMAIN)).toBe(token);
    expect(parseCrmBccAddress([`crm+${token}@other.test`], DOMAIN)).toBeNull();
    expect(parseCrmBccAddress([`crm+short@${DOMAIN}`], DOMAIN)).toBeNull();
    expect(parseCrmBccAddress([`crm+${token}@${DOMAIN}`], '')).toBeNull();
  });
});

/** Workspace con su dueño (admin) y una persona miembro con el CRM. */
async function setup() {
  const owner = await makeUser('bcc-owner');
  const rep = await makeUser('bcc-rep');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, rep.id, 'member');
  return { owner, rep, team, ws: owner.id };
}

async function tokenFor(ws: string, personId: string): Promise<string> {
  const { address } = await getCrmBccAddress(ws, personId);
  return parseCrmBccAddress([address!])!;
}

function email(from: string, over: Partial<CrmBccInboundEmail> = {}): CrmBccInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from,
    to: [],
    cc: [],
    subject: 'Proposal',
    text: 'Here is the proposal.',
    messageId: `<${uid()}@mail.acme.test>`,
    headers: {},
    authentication: null,
    ...over,
  };
}

async function emailsOf(ws: string) {
  return (await getDb()
    .prepare('SELECT id, source, direction, person_id, subject, activity_id, from_email, body_text FROM crm_emails WHERE user_id = ? ORDER BY created_at')
    .all(ws)) as Array<{ id: string; source: string; direction: string; person_id: string; subject: string; activity_id: string | null; from_email: string; body_text: string }>;
}

describe('dirección por persona', () => {
  it('es estable, distinta por persona y rotar deja la vieja sin efecto', async () => {
    const s = await setup();
    const a1 = await getCrmBccAddress(s.ws, s.owner.id);
    expect(a1.address).toMatch(new RegExp(`^crm\\+[a-f0-9]{32}@${DOMAIN.replace(/\./g, '\\.')}$`));
    expect((await getCrmBccAddress(s.ws, s.owner.id)).address).toBe(a1.address);
    expect((await getCrmBccAddress(s.ws, s.rep.id)).address).not.toBe(a1.address);
    const old = parseCrmBccAddress([a1.address!])!;
    const rotated = await getCrmBccAddress(s.ws, s.owner.id, { rotate: true });
    expect(rotated.address).not.toBe(a1.address);
    expect(await processCrmBccInbound(old, email(s.owner.email!, { to: ['x@customer.test'] }))).toEqual({ status: 'skipped', reason: 'unknown_address' });
  });

  it('sin dominio de entrada no hay dirección', async () => {
    const s = await setup();
    delete process.env.CHAT_INBOUND_DOMAIN;
    try {
      expect((await getCrmBccAddress(s.ws, s.owner.id)).address).toBeNull();
    } finally {
      process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
    }
  });
});

describe('registrar', () => {
  it('BCC: enviado, en el timeline del contacto, autor = dueño de la dirección; sin duplicar', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `buyer-${uid()}@customer.test`, firstName: 'Buyer' });
    const token = await tokenFor(s.ws, s.rep.id);
    const msg = email(`Rep <${s.rep.email}>`, { to: [`Buyer <${contact.email}>`] });
    const res = await processCrmBccInbound(token, msg);
    expect(res).toMatchObject({ status: 'logged', direction: 'out', kind: 'bcc', contactIds: [contact.id], createdContacts: 0 });
    const rows = await emailsOf(s.ws);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'bcc', direction: 'out', person_id: s.rep.id, subject: 'Proposal' });
    const activity = (await getDb().prepare('SELECT type, owner_id FROM crm_activities WHERE id = ?').get(rows[0].activity_id)) as { type: string; owner_id: string };
    expect(activity).toEqual({ type: 'email', owner_id: s.rep.id });
    const { threads } = await listEmailThreads(s.ws, { contactId: contact.id });
    expect(threads).toHaveLength(1);
    expect(events.emitted).toContain('email.sent');

    // Reintento del webhook (mismo id) y el mismo email por otra vía (mismo Message-ID).
    expect(await processCrmBccInbound(token, msg)).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(await processCrmBccInbound(token, { ...msg, emailId: `e-${uid()}` })).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(await emailsOf(s.ws)).toHaveLength(1);

    // El sync de Gmail trae después el mismo email: no se duplica.
    const stored = await storeGmailMessage(s.ws, s.rep.id, s.rep.email!, {
      id: `g${uid()}`,
      threadId: `t${uid()}`,
      labelIds: ['SENT'],
      subject: 'Proposal',
      from: s.rep.email!,
      to: contact.email,
      cc: '',
      messageId: msg.messageId!,
      inReplyTo: '',
      references: '',
      snippet: '',
      text: 'Here is the proposal.',
      html: '',
      internalDate: new Date().toISOString(),
    });
    expect(stored).toBe(false);
    expect(await emailsOf(s.ws)).toHaveLength(1);
  });

  it('reenvío de un email recibido: se registra el original como recibido del remitente', async () => {
    const s = await setup();
    const sender = `casey-${uid()}@customer.test`;
    const contact = await createContact(s.ws, { email: sender });
    const token = await tokenFor(s.ws, s.owner.id);
    const text = ['---------- Forwarded message ---------', `From: Casey <${sender}>`, 'Date: Mon, Dec 7, 2026 at 10:00 AM', 'Subject: Pricing question', `To: <${s.owner.email}>`, '', 'How much is it?'].join('\n');
    const res = await processCrmBccInbound(token, email(s.owner.email!, { to: [`crm+${token}@${DOMAIN}`], subject: 'Fwd: Pricing question', text }));
    expect(res).toMatchObject({ status: 'logged', direction: 'in', kind: 'forward', contactIds: [contact.id] });
    const [row] = await emailsOf(s.ws);
    expect(row).toMatchObject({ direction: 'in', subject: 'Pricing question', body_text: 'How much is it?' });
    expect(row.from_email).toContain(sender);
    // El mismo email reenviado otra vez (otro id y otro Message-ID) no se duplica.
    expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [`crm+${token}@${DOMAIN}`], text }))).toEqual({ status: 'skipped', reason: 'duplicate' });
  });

  it('un reenvío sin email original reconocible, o solo a la dirección, no registra', async () => {
    const s = await setup();
    const token = await tokenFor(s.ws, s.owner.id);
    expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [`crm+${token}@${DOMAIN}`], text: 'just a note' }))).toEqual({
      status: 'skipped',
      reason: 'no_recipients',
    });
  });

  it('otro remitente (aunque sepa la dirección) no registra nada', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `c-${uid()}@customer.test` });
    const token = await tokenFor(s.ws, s.owner.id);
    expect(await processCrmBccInbound(token, email('Mallory <mallory@evil.test>', { to: [contact.email] }))).toEqual({ status: 'skipped', reason: 'not_owner' });
    expect(await processCrmBccInbound(token, email(s.rep.email!, { to: [contact.email] }))).toEqual({ status: 'skipped', reason: 'not_owner' });
    expect(await emailsOf(s.ws)).toHaveLength(0);
  });

  it('DMARC fallido y respuestas automáticas se descartan', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `c-${uid()}@customer.test` });
    const token = await tokenFor(s.ws, s.owner.id);
    expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [contact.email], authentication: { spf: 'pass', dkim: 'pass', dmarc: 'fail' } as never }))).toEqual({
      status: 'skipped',
      reason: 'auth_failed',
    });
    expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [contact.email], headers: { 'auto-submitted': 'auto-replied' } }))).toEqual({
      status: 'skipped',
      reason: 'auto_submitted',
    });
  });

  it('una persona con email en el dominio de la app registra igual; el dominio de entrada no', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `c-${uid()}@customer.test` });
    const token = await tokenFor(s.ws, s.owner.id);
    const before = process.env.EMAIL_FROM;
    process.env.EMAIL_FROM = `zerosoft <notifications@${s.owner.email!.split('@')[1]}>`;
    try {
      expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [contact.email] }))).toMatchObject({ status: 'logged' });
    } finally {
      if (before === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = before;
    }
    expect(await processCrmBccInbound(token, email(`loop@${DOMAIN}`, { to: [contact.email] }))).toEqual({ status: 'skipped', reason: 'own_sender' });
  });

  it('desconocidos: se crean como contactos (con nombre y dueño) o, con "ignorar", no se guarda nada', async () => {
    const s = await setup();
    const token = await tokenFor(s.ws, s.rep.id);
    expect(await getBccUnknown(s.ws)).toBe('create');
    const addr = `new-${uid()}@prospect.test`;
    const res = await processCrmBccInbound(token, email(s.rep.email!, { to: [`Nora Lee <${addr}>`] }));
    expect(res).toMatchObject({ status: 'logged', createdContacts: 1 });
    const created = (await getDb().prepare('SELECT first_name, last_name, owner_id FROM crm_contacts WHERE user_id = ? AND email = ?').get(s.ws, addr)) as Record<string, string>;
    expect(created).toEqual({ first_name: 'Nora', last_name: 'Lee', owner_id: s.rep.id });

    await setBccUnknown(s.ws, 'ignore');
    const other = `other-${uid()}@prospect.test`;
    expect(await processCrmBccInbound(token, email(s.rep.email!, { to: [other] }))).toEqual({ status: 'skipped', reason: 'no_contact' });
    expect(await getDb().prepare('SELECT 1 FROM crm_contacts WHERE user_id = ? AND email = ?').get(s.ws, other)).toBeUndefined();
    expect(await emailsOf(s.ws)).toHaveLength(1);
  });

  it('lista "Nunca registrar": esas direcciones no se asocian; si son todas, no se registra', async () => {
    const s = await setup();
    const keep = await createContact(s.ws, { email: `keep-${uid()}@customer.test` });
    const skip = await createContact(s.ws, { email: `skip-${uid()}@blocked.test` });
    await setNeverLog(s.ws, ['blocked.test']);
    const token = await tokenFor(s.ws, s.owner.id);
    expect(await processCrmBccInbound(token, email(s.owner.email!, { to: [skip.email] }))).toEqual({ status: 'skipped', reason: 'never_log' });
    const res = await processCrmBccInbound(token, email(s.owner.email!, { to: [skip.email], cc: [keep.email] }));
    expect(res).toMatchObject({ status: 'logged', contactIds: [keep.id] });
  });

  it('contactos que la persona no ve: no se registra en ellos ni se crea otro con su email', async () => {
    const s = await setup();
    await setMemberVisibility(s.ws, 'mine');
    const hidden = await createContact(s.ws, { email: `hidden-${uid()}@customer.test`, ownerId: s.owner.id });
    const token = await tokenFor(s.ws, s.rep.id);
    expect(await processCrmBccInbound(token, email(s.rep.email!, { to: [hidden.email] }))).toEqual({ status: 'skipped', reason: 'no_contact' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_contacts WHERE user_id = ? AND email = ?').get(s.ws, hidden.email)) as { n: number };
    expect(Number(n.n)).toBe(1);
    expect(await emailsOf(s.ws)).toHaveLength(0);
    // Con otro destinatario visible, se registra solo en ese.
    const mine = await createContact(s.ws, { email: `mine-${uid()}@customer.test`, ownerId: s.rep.id });
    const res = await processCrmBccInbound(token, email(s.rep.email!, { to: [hidden.email, mine.email] }));
    expect(res).toMatchObject({ status: 'logged', contactIds: [mine.id] });
  });

  it('quien ya no está en el workspace: su dirección deja de valer', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `c-${uid()}@customer.test` });
    const token = await tokenFor(s.ws, s.rep.id);
    await removeMember(s.team.id, s.rep.id);
    expect(await processCrmBccInbound(token, email(s.rep.email!, { to: [contact.email] }))).toEqual({ status: 'skipped', reason: 'no_access' });
  });
});

describe('webhook (CHAT_INBOUND_FAKE)', () => {
  it('crm+… en received_for (CCO) registra una vez', async () => {
    const s = await setup();
    const contact = await createContact(s.ws, { email: `c-${uid()}@customer.test` });
    const { address } = await getCrmBccAddress(s.ws, s.owner.id);
    process.env.CHAT_INBOUND_FAKE = '1';
    try {
      const event = {
        type: 'email.received',
        data: {
          email_id: `e-${crypto.randomUUID()}`,
          from: `Owner <${s.owner.email}>`,
          to: [contact.email],
          received_for: [address],
          message_id: `<${uid()}@mail.acme.test>`,
          subject: 'Follow-up',
          text: 'Following up.',
          headers: {},
        },
      };
      const post = () =>
        inbound.POST(new Request('http://x/api/chat/inbound-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event) }));
      const first = await post();
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ ok: true, crm: 'logged' });
      expect(await (await post()).json()).toEqual({ ok: true, crm: 'skipped', reason: 'duplicate' });
      expect(await emailsOf(s.ws)).toHaveLength(1);
    } finally {
      delete process.env.CHAT_INBOUND_FAKE;
    }
  });
});
