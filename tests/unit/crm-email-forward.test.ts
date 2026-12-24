import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { makeUser } from './helpers';
import { forwardBody, forwardSubject } from '@/lib/crm-email-forward';
import { markdownToEmailHtml, emailMarkdownToText, listEmailThreads, sendCrmEmail } from '@/lib/crm-email';

const LABELS = { header: '---------- Forwarded message ----------', from: 'From', date: 'Date', subject: 'Subject', to: 'To', cc: 'Cc' };

describe('reenviar un email del CRM', () => {
  it('el asunto lleva Fwd: una sola vez, también si ya venía reenviado en otro idioma', () => {
    expect(forwardSubject('Proposal')).toBe('Fwd: Proposal');
    expect(forwardSubject('  Proposal ')).toBe('Fwd: Proposal');
    expect(forwardSubject('Fwd: Proposal')).toBe('Fwd: Proposal');
    expect(forwardSubject('FW: Proposal')).toBe('FW: Proposal');
    expect(forwardSubject('RV: Propuesta')).toBe('RV: Propuesta');
    expect(forwardSubject('Enc: Proposta')).toBe('Enc: Proposta');
    expect(forwardSubject('Re: Proposal')).toBe('Fwd: Re: Proposal');
    expect(forwardSubject('')).toBe('Fwd:');
  });

  it('el cuerpo arranca con el encabezado del original y sigue con su texto', () => {
    const body = forwardBody(
      { from: 'Ana <ana@client.test>', to: 'me@acme.test', cc: 'boss@client.test', subject: 'Proposal', sentAt: 'Dec 24, 2026, 10:00 AM', body: 'Hi,\nprice is 2 * 3.\n\n- not a list' },
      LABELS,
    );
    expect(emailMarkdownToText(body)).toBe(
      '---------- Forwarded message ----------\nFrom: Ana <ana@client.test>\nDate: Dec 24, 2026, 10:00 AM\nSubject: Proposal\nTo: me@acme.test\nCc: boss@client.test\n\nHi,\nprice is 2 * 3.\n\n- not a list',
    );
    // El texto plano del original no se vuelve formato: ni lista ni cursiva, y la dirección entre <> queda a la vista.
    const html = markdownToEmailHtml(body, { base: 'https://app.test' });
    expect(html).not.toMatch(/<ul|<em>|<hr/);
    expect(html).toContain('From: Ana &lt;');
    expect(html).toContain('ana@client.test</a>&gt;');
    expect(html).toContain('price is 2 * 3.');
  });

  it('un original con formato lo conserva; sin copia no hay línea de Cc; se recorta al tope', () => {
    const body = forwardBody({ from: 'me@acme.test', to: 'ana@client.test', subject: 'Plan', sentAt: 'today', body: 'Hi Ana', bodyMd: 'Hi **Ana**\n\n- one\n- two' }, LABELS);
    expect(body).not.toContain('Cc:');
    expect(body.endsWith('Hi **Ana**\n\n- one\n- two')).toBe(true);
    const html = markdownToEmailHtml(body, { base: 'https://app.test' });
    expect(html).toContain('<strong>Ana</strong>');
    expect(html).toMatch(/<ul/);
    expect(forwardBody({ from: 'a', to: 'b', subject: 's', sentAt: 'd', body: 'x'.repeat(500) }, LABELS, 200).length).toBeLessThanOrEqual(200);
  });
});

describe('un reenvío en el timeline', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('es otro hilo y su título conserva el Fwd:; el de una respuesta sigue sin el Re:', async () => {
    const u = await makeUser('fwd-thread');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const send = (subject: string, to: string) =>
      sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to, subject, body: 'x', tracking: false });
    expect((await send('Plan', 'a@client.test')).ok).toBe(true);
    expect((await send('Fwd: Plan', 'boss@client.test')).ok).toBe(true);
    expect((await send('Re: Budget', 'a@client.test')).ok).toBe(true);
    const subjects = (await listEmailThreads(u.id, { contactId: c.id })).threads.map((t) => t.subject).sort();
    expect(subjects).toEqual(['Budget', 'Fwd: Plan', 'Plan']);
  });
});
