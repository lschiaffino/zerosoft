import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { upsertIntegration } from '@/lib/integrations';
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE } from '@/lib/gmail';
import { listEmailThreads, sendCrmEmail } from '@/lib/crm-email';
import { parseRecipients, RECIPIENTS_MAX, replyRecipients, resolveRecipients } from '@/lib/crm-email-recipients';
import { getEmailSignature, normalizeSignature, setEmailSignature, SIGNATURE_MAX, withSignature } from '@/lib/crm-email-signature';
import { FOLLOW_UP_OPTIONS, followUpDueDate, isFollowUpOption } from '@/lib/crm-followup';
import { makeUser } from './helpers';

describe('destinatarios de un email del CRM', () => {
  it('separa por coma, punto y coma o salto de línea, y saca repetidos sin distinguir mayúsculas', () => {
    expect(parseRecipients('ana@acme.test, Bruno@acme.test;carla@acme.test\nANA@acme.test')).toEqual({
      list: ['ana@acme.test', 'Bruno@acme.test', 'carla@acme.test'],
      invalid: [],
    });
  });

  it('de "Nombre <dirección>" toma la dirección', () => {
    expect(parseRecipients('Ana Pérez <ana@acme.test>, "Bruno" <bruno@acme.test>').list).toEqual(['ana@acme.test', 'bruno@acme.test']);
  });

  it('junta lo que no es una dirección', () => {
    expect(parseRecipients('ana@acme.test, bruno, carla@, @acme.test, d e@acme.test')).toEqual({
      list: ['ana@acme.test'],
      invalid: ['bruno', 'carla@', '@acme.test', 'd e@acme.test'],
    });
    expect(parseRecipients('')).toEqual({ list: [], invalid: [] });
    expect(parseRecipients(null)).toEqual({ list: [], invalid: [] });
  });

  it('cada dirección va una sola vez: gana Para, después CC', () => {
    expect(resolveRecipients({ to: 'ana@acme.test', cc: 'Ana@acme.test, bruno@acme.test', bcc: 'bruno@acme.test, jefa@mio.test' })).toEqual({
      ok: true,
      to: ['ana@acme.test'],
      cc: ['bruno@acme.test'],
      bcc: ['jefa@mio.test'],
    });
  });

  it('sin Para, con una dirección mal escrita o con demasiadas, no se manda', () => {
    expect(resolveRecipients({ to: '  ', cc: 'bruno@acme.test' })).toEqual({ ok: false, error: 'missing_recipient' });
    expect(resolveRecipients({ to: 'ana@acme.test', cc: 'bruno' })).toEqual({ ok: false, error: 'invalid_recipient' });
    const many = Array.from({ length: RECIPIENTS_MAX + 1 }, (_, i) => `p${i}@acme.test`).join(',');
    expect(resolveRecipients({ to: 'ana@acme.test', bcc: many })).toEqual({ ok: false, error: 'too_many_recipients' });
  });
});

describe('responder un hilo: a quién va', () => {
  const msg = (direction: 'in' | 'out', from: string, to: string, cc = '') => ({ direction, from, to, cc });

  it('al último email recibido: a quien lo mandó, con copia a los demás menos la casilla propia', () => {
    const thread = [
      msg('out', 'yo@mio.test', 'ana@client.test', 'jefe@client.test'),
      msg('in', 'Ana Pérez <ana@client.test>', 'Yo <yo@mio.test>, legal@client.test', 'jefe@client.test, YO@mio.test'),
    ];
    expect(replyRecipients(thread)).toEqual({ to: 'ana@client.test', cc: 'legal@client.test, jefe@client.test' });
  });

  it('si en el hilo no mandé nada, no se sabe cuál es mi casilla: quedan solo las copias', () => {
    expect(replyRecipients([msg('in', 'ana@client.test', 'yo@mio.test, otro@client.test', 'jefe@client.test')])).toEqual({
      to: 'ana@client.test',
      cc: 'jefe@client.test',
    });
  });

  it('si lo último lo mandé yo, va a los mismos destinatarios y copias', () => {
    const thread = [msg('in', 'ana@client.test', 'yo@mio.test'), msg('out', 'yo@mio.test', 'ana@client.test, bruno@client.test', 'jefe@client.test, ana@client.test')];
    expect(replyRecipients(thread)).toEqual({ to: 'ana@client.test, bruno@client.test', cc: 'jefe@client.test' });
  });

  it('sin direcciones que sirvan, nada', () => {
    expect(replyRecipients([])).toBeNull();
    expect(replyRecipients([msg('in', 'sin direccion', 'yo@mio.test')])).toBeNull();
  });
});

describe('tarea de seguimiento: vencimiento', () => {
  // Jueves 17 de diciembre de 2026, a la tarde (hora local).
  const thu = new Date(2026, 11, 17, 16, 30);

  it('hoy, mañana y semanas son días corridos', () => {
    expect(followUpDueDate('today', thu)).toBe('2026-12-17');
    expect(followUpDueDate('tomorrow', thu)).toBe('2026-12-18');
    expect(followUpDueDate('w1', thu)).toBe('2026-12-24');
    expect(followUpDueDate('w2', thu)).toBe('2026-12-31');
  });

  it('los días hábiles saltean el fin de semana', () => {
    // Jueves + 2 hábiles = lunes; + 3 hábiles = martes.
    expect(followUpDueDate('bd2', thu)).toBe('2026-12-21');
    expect(followUpDueDate('bd3', thu)).toBe('2026-12-22');
    // Desde un sábado, el primer día hábil es el lunes.
    expect(followUpDueDate('bd2', new Date(2026, 11, 19, 9, 0))).toBe('2026-12-22');
  });

  it('un mes después es el mismo día, o el último del mes si no existe', () => {
    expect(followUpDueDate('m1', thu)).toBe('2027-01-17');
    expect(followUpDueDate('m3', thu)).toBe('2027-03-17');
    expect(followUpDueDate('m1', new Date(2027, 0, 31, 12, 0))).toBe('2027-02-28');
    expect(followUpDueDate('m3', new Date(2026, 10, 30, 12, 0))).toBe('2027-02-28');
  });

  it('solo valen las opciones de la lista', () => {
    for (const o of FOLLOW_UP_OPTIONS) expect(isFollowUpOption(o)).toBe(true);
    expect(isFollowUpOption('y1')).toBe(false);
    expect(isFollowUpOption(3)).toBe(false);
  });
});

describe('firma de email', () => {
  it('se normaliza y se agrega al final del cuerpo', () => {
    expect(normalizeSignature('\r\n\r\nAna Pérez  \r\nVentas, Acme\t\r\n\r\n')).toBe('Ana Pérez\nVentas, Acme');
    expect(withSignature('Hola Bruno,\n\nTe paso la propuesta.\n\n', 'Ana Pérez\nVentas, Acme')).toBe('Hola Bruno,\n\nTe paso la propuesta.\n\nAna Pérez\nVentas, Acme');
    expect(withSignature('Hola', '   ')).toBe('Hola');
    expect(withSignature('', 'Ana')).toBe('Ana');
  });

  it('es de cada persona en cada workspace: una no ve ni pisa la de otra', async () => {
    const ws = await makeUser('sig-ws');
    const other = await makeUser('sig-other');
    expect(await getEmailSignature(ws.id, ws.id)).toBe('');
    expect(await setEmailSignature(ws.id, ws.id, ' Ana Pérez \n\n')).toBe('Ana Pérez');
    await setEmailSignature(ws.id, other.id, 'Bruno Díaz');
    expect(await getEmailSignature(ws.id, ws.id)).toBe('Ana Pérez');
    expect(await getEmailSignature(ws.id, other.id)).toBe('Bruno Díaz');
    // La misma persona en otro workspace no la tiene.
    expect(await getEmailSignature(other.id, ws.id)).toBe('');
    // Vacía la borra; larga se corta en el tope.
    expect(await setEmailSignature(ws.id, ws.id, '   ')).toBe('');
    expect(await getEmailSignature(ws.id, ws.id)).toBe('');
    expect((await setEmailSignature(ws.id, ws.id, 'x'.repeat(SIGNATURE_MAX + 50))).length).toBe(SIGNATURE_MAX);
  });
});

describe('enviar con CC, CCO y firma', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function row(id: string): Promise<CrmEmailRow> {
    return (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(id)) as CrmEmailRow;
  }

  it('guarda Para, CC y CCO, agrega la firma y deja el email en la ficha de los contactos en copia', async () => {
    const u = await makeUser('cc');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana@client.test' });
    const bruno = await createContact(u.id, { firstName: 'Bruno', email: 'bruno@client.test' });
    const oculta = await createContact(u.id, { firstName: 'Carla', email: 'carla@client.test' });
    await setEmailSignature(u.id, u.id, 'Ana Vendedora\nAcme');

    const sent = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: ana.id,
      to: 'ana@client.test',
      cc: 'Bruno@client.test, externo@otro.test',
      bcc: 'carla@client.test',
      subject: 'Propuesta',
      body: 'Va la propuesta.',
      signature: true,
      tracking: false,
    });
    if (!sent.ok) throw new Error(sent.error);
    const saved = await row(sent.email.id);
    expect(saved.to_emails).toBe('ana@client.test');
    expect(saved.cc_emails).toBe('Bruno@client.test, externo@otro.test');
    expect(saved.bcc_emails).toBe('carla@client.test');
    expect(saved.body_text).toBe('Va la propuesta.\n\nAna Vendedora\nAcme');
    expect(saved.body_html).toContain('Ana Vendedora<br />Acme');

    // En la ficha de Ana y en la de Bruno (CC); en la de Carla (CCO) no.
    const inAna = (await listEmailThreads(u.id, { contactId: ana.id })).threads;
    expect(inAna).toHaveLength(1);
    expect(inAna[0].messages[0]).toMatchObject({ cc: 'Bruno@client.test, externo@otro.test', bcc: 'carla@client.test' });
    expect((await listEmailThreads(u.id, { contactId: bruno.id })).threads).toHaveLength(1);
    expect((await listEmailThreads(u.id, { contactId: oculta.id })).threads).toHaveLength(0);
  });

  it('sin pedir la firma no se agrega (secuencias y workflows), y sin firma guardada el cuerpo queda igual', async () => {
    const u = await makeUser('nosig');
    const c = await createContact(u.id, { email: 'x@client.test' });
    await setEmailSignature(u.id, u.id, 'Firma');
    const plain = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'x@client.test', subject: 's', body: 'Hola', tracking: false });
    expect(plain.ok && plain.email.body_text).toBe('Hola');
    await setEmailSignature(u.id, u.id, '');
    const asked = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'x@client.test', subject: 's', body: 'Hola', signature: true, tracking: false });
    expect(asked.ok && asked.email.body_text).toBe('Hola');
  });

  it('una dirección mal escrita no manda nada', async () => {
    const u = await makeUser('bad');
    const c = await createContact(u.id, { email: 'x@client.test' });
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'x@client.test', cc: 'no-es-un-mail', subject: 's', body: 'b' });
    expect(res).toEqual({ ok: false, error: 'invalid_recipient' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_emails WHERE user_id = ?').get(u.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('por Gmail, CC y CCO van en los headers del mensaje', async () => {
    const u = await makeUser('gm');
    const c = await createContact(u.id, { email: 'x@client.test' });
    await upsertIntegration({
      userId: u.id,
      provider: 'gmail',
      email: 'me@acme.test',
      accessToken: 'tok',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
      scope: `openid email ${GMAIL_READ_SCOPE} ${GMAIL_SEND_SCOPE}`,
    });
    const raws: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.pathname.endsWith('/messages/send')) {
          raws.push(Buffer.from((JSON.parse(String(init?.body ?? '{}')) as { raw: string }).raw, 'base64url').toString('utf8'));
          return json({ id: 'sent-1', threadId: 'thr-1' });
        }
        // El Message-ID del enviado.
        return json({ id: 'sent-1', threadId: 'thr-1', payload: { headers: [{ name: 'Message-ID', value: '<sent-1@mail.gmail.com>' }] } });
      }),
    );
    const res = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: c.id,
      to: 'x@client.test, y@client.test',
      cc: 'jefe@client.test',
      bcc: 'archivo@mio.test',
      subject: 'Hola',
      body: 'Cuerpo',
      tracking: false,
    });
    expect(res.ok && res.via).toBe('gmail');
    expect(raws).toHaveLength(1);
    expect(raws[0]).toContain('To: x@client.test, y@client.test');
    expect(raws[0]).toContain('Cc: jefe@client.test');
    expect(raws[0]).toContain('Bcc: archivo@mio.test');
  });
});
