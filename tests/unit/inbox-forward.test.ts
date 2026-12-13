/**
 * Inbox, reenviar un correo (lib/inbox/forward.ts): sale como correo nuevo desde la cuenta del hilo, con la nota, el
 * bloque del original y sus adjuntos (o sin ellos), Cc y Bcc, y asunto "Fwd: ...". Solo la dueña: otra persona del
 * workspace recibe 404. Gmail de prueba (INBOX_FAKE=1) y Graph simulado (MS_GRAPH_FAKE=1). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getAccount } from '@/lib/inbox/core';
import { forwardEmail, forwardSubject, forwardText } from '@/lib/inbox/forward';
import { forwardHtml } from '@/lib/inbox/forward-text';
import { forwardableHtml } from '@/lib/inbox/email-html';
import { emailPartsQuoted } from '@/lib/inbox/email-format';
import { connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect, syncOutlook } from '@/lib/inbox/outlook';
import { messageActionSchema } from '@/lib/inbox/schemas';
import { fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('el texto y el asunto', () => {
  it('Fwd: una sola vez', () => {
    expect(forwardSubject('Contrato')).toBe('Fwd: Contrato');
    expect(forwardSubject('Fwd: Contrato')).toBe('Fwd: Contrato');
    expect(forwardSubject('RV: Contrato')).toBe('RV: Contrato');
  });

  it('la nota arriba, el bloque del original con De, Fecha, Asunto, Para y Cc, y su texto', () => {
    const text = forwardText('Mirá esto', {
      senderName: 'Ana Pérez',
      senderHandle: 'ana@example.test',
      fromMe: false,
      own: 'yo@example.test',
      sentAt: '2026-12-01T10:00:00.000Z',
      subject: 'Contrato',
      emailTo: 'yo@example.test',
      emailCc: 'bruno@example.test',
      body: 'Te mando el contrato.',
    });
    expect(text.split('\n')).toEqual([
      'Mirá esto',
      '',
      '---------- Forwarded message ---------',
      'From: Ana Pérez <ana@example.test>',
      'Date: Tue, 01 Dec 2026 10:00:00 GMT',
      'Subject: Contrato',
      'To: yo@example.test',
      'Cc: bruno@example.test',
      '',
      'Te mando el contrato.',
    ]);
    // Sin nota: arranca con el bloque. Un correo mío: De es mi dirección.
    expect(forwardText('', { senderName: '', senderHandle: '', fromMe: true, own: 'yo@example.test', sentAt: 'x', subject: 'S', emailTo: '', emailCc: '', body: 'b' })).toMatch(/^---------- Forwarded message ---------\nFrom: yo@example\.test\nDate: x\n/);
  });

  it('el HTML del original: limpio, con sus imágenes al Content-ID nuevo y el encabezado escapado', () => {
    const html = forwardableHtml('<p onclick="x()">Hola <b>vos</b></p><script>alert(1)</script><img src="cid:Logo@Ex.test" alt="Logo"><img src="cid:otra@ex.test" alt="Otra"><a href="https://ex.test/a">link</a>', new Map([['logo@ex.test', 'fwd1.a@zerosoft']]));
    expect(html).toContain('<p>Hola <b>vos</b></p>');
    expect(html).not.toMatch(/script|onclick/);
    expect(html).toContain('<img alt="Logo" src="cid:fwd1.a@zerosoft" />');
    // La que no se pudo bajar queda sin src.
    expect(html).toContain('<img alt="Otra" />');
    expect(html).toContain('<a href="https://ex.test/a">link</a>');
    const block = forwardHtml({ senderName: 'Ana <x>', senderHandle: 'ana@example.test', fromMe: false, own: '', sentAt: '2026-12-01T10:00:00.000Z', subject: 'S & co', emailTo: '', emailCc: '', body: '' }, '<p>orig</p>');
    expect(block).toContain('From: Ana &lt;x&gt; &lt;ana@example.test&gt;');
    expect(block).toContain('Subject: S &amp; co');
    expect(block.endsWith('<p>orig</p></div>')).toBe(true);
  });

  it('la nota y la firma arriba del original, en texto y en HTML', () => {
    const p = emailPartsQuoted('Mirá **esto**', 'Juan', { text: 'BLOQUE', html: '<div>BLOQUE</div>' });
    expect(p.text).toBe('Mirá esto\n\n-- \nJuan\n\nBLOQUE');
    expect(p.html).toMatch(/<strong>esto<\/strong>.*Juan.*<br><div>BLOQUE<\/div>$/s);
    expect(emailPartsQuoted('', '', { text: 'BLOQUE', html: '<div>B</div>' })).toEqual({ text: 'BLOQUE', html: '<br><div>B</div>', images: [] });
  });

  it('el esquema de la acción', () => {
    expect(messageActionSchema.parse({ action: 'forwardEmail', to: 'a@example.test' })).toMatchObject({ action: 'forwardEmail', body: '' });
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let messageId = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-forward');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    // fake-t1: el contrato con dos adjuntos.
    messageId = (
      (await getDb()
        .prepare("SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND t.external_id = 'fake-t1' ORDER BY m.sent_at LIMIT 1")
        .get(w.member.id, accountId)) as { id: string }
    ).id;
    vi.unstubAllEnvs();
  });

  it('sale con la nota, el original, sus adjuntos, Cc y Bcc, y crea un hilo nuevo', async () => {
    const t = await forwardEmail(w.member.id, messageId, { to: 'dana@example.test', cc: 'eli@example.test', bcc: 'fede@example.test', note: 'Para que lo veas' });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent).toMatchObject({ to: 'dana@example.test', cc: 'eli@example.test', bcc: 'fede@example.test', subject: 'Fwd: Contrato de alquiler' });
    expect(sent.text).toMatch(/^Para que lo veas\n\n---------- Forwarded message ---------\nFrom: Ana Pérez <ana@example\.test>/);
    expect(sent.text).toContain('te mando el contrato');
    expect(sent.attachments?.map((a) => a.filename)).toEqual(['contrato-alquiler.pdf', 'planos-del-departamento.zip']);
    const own = (await getDb().prepare('SELECT meta, email_cc FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { meta: string; email_cc: string };
    expect(own.email_cc).toBe('eli@example.test');
    expect(JSON.parse(own.meta).attachments).toHaveLength(2);
  });

  it('sin los adjuntos y con otro asunto', async () => {
    await forwardEmail(w.member.id, messageId, { to: 'dana@example.test', note: '', subject: 'El contrato', includeAttachments: false });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.subject).toBe('El contrato');
    expect(sent.attachments).toBeUndefined();
  });

  it('un correo con HTML sale con su formato y su imagen adentro, no como adjunto', async () => {
    // fake-t2: el resumen del banco, con HTML, un script y la firma como imagen del correo (cid:).
    const bank = (await getDb()
      .prepare("SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND t.external_id = 'fake-t2' ORDER BY m.sent_at LIMIT 1")
      .get(w.member.id, accountId)) as { id: string };
    const t = await forwardEmail(w.member.id, bank.id, { to: 'dana@example.test', note: 'Mirá' });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.html).toContain('<h1 style="color:#0a5">Tu resumen</h1>');
    expect(sent.html).toContain('---------- Forwarded message ---------');
    expect(sent.html).not.toContain('<script');
    expect(sent.html).toMatch(/src="cid:fwd1\.[a-z0-9]+@zerosoft"/);
    expect(sent.inline).toHaveLength(1);
    expect(sent.inline![0]).toMatchObject({ mimetype: 'image/png' });
    expect(sent.html).toContain(`cid:${sent.inline![0].cid}`);
    expect(sent.attachments).toBeUndefined();
    expect(sent.text).toMatch(/^Mirá\n\n---------- Forwarded message ---------/);
    // En el hilo nuevo se ve con formato: el HTML queda guardado y marcado como nuestro.
    const own = (await getDb().prepare('SELECT id, meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { id: string; meta: string };
    expect(JSON.parse(own.meta)).toMatchObject({ ownHtml: true, inline: [{ type: 'image/png' }] });
    const stored = (await getDb().prepare('SELECT html FROM inbox_email_html WHERE message_id = ?').get(own.id)) as { html: string };
    expect(stored.html).toContain('Tu resumen');
  });

  it('por la ruta: la dueña reenvía (201, el hilo nuevo); otra persona del workspace, 404', async () => {
    const { PATCH } = await import('@/lib/routes/inbox/messages/[id]/route');
    const call = () =>
      PATCH(new Request(`http://localhost/api/inbox/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ action: 'forwardEmail', to: 'gina@example.test', body: 'Hola' }), headers: { 'content-type': 'application/json' } }), {
        params: Promise.resolve({ id: messageId }),
      });
    session.user = asMember(w.owner, w.member);
    const ok = await call();
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { thread: { channel: string } }).thread.channel).toBe('gmail');
    session.user = w.owner;
    expect((await call()).status).toBe(404);
  });

  it('un mensaje de otra persona: 404, sin mandar nada', async () => {
    const before = fakeGmailSent().length;
    await expect(forwardEmail(w.owner.id, messageId, { to: 'x@example.test', note: '' })).rejects.toMatchObject({ code: 'not_found' });
    expect(fakeGmailSent().length).toBe(before);
  });
});

describe('Outlook (Graph simulado)', () => {
  let w: AccessWorkspace;
  let accountId = '';

  beforeEach(() => vi.stubEnv('MS_GRAPH_FAKE', '1'));
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-forward-ol');
    accountId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    await syncOutlook(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });

  it('reenvía un correo con sus adjuntos como correo nuevo', async () => {
    const row = (await getDb()
      .prepare("SELECT m.id, m.meta FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND m.from_me = 0 AND m.meta LIKE '%attachments%' ORDER BY m.sent_at LIMIT 1")
      .get(w.member.id, accountId)) as { id: string; meta: string };
    const names = (JSON.parse(row.meta) as { attachments: Array<{ name: string }> }).attachments.map((a) => a.name);
    await forwardEmail(w.member.id, row.id, { to: 'hugo@example.test', note: 'Mirá' });
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.toRecipients.map((r) => r.emailAddress.address)).toEqual(['hugo@example.test']);
    expect(sent.subject).toMatch(/^Fwd: /);
    expect(sent.attachments.map((a) => a.name)).toEqual(names);
    // El original de Outlook tiene HTML: sale con él.
    expect(sent.body.contentType.toLowerCase()).toBe('html');
    expect(sent.body.content).toContain('---------- Forwarded message ---------');
  });

  it('la imagen de adentro del original va como adjunto en línea con su contentId', async () => {
    const row = (await getDb()
      .prepare("SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND m.from_me = 0 AND m.meta LIKE '%club.fake-outlook.test%' LIMIT 1")
      .get(w.member.id, accountId)) as { id: string };
    await forwardEmail(w.member.id, row.id, { to: 'hugo@example.test', note: '' });
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.body.content).toContain('<h2>Novedades</h2>');
    const img = sent.attachments.find((a) => a.isInline);
    expect(img).toBeTruthy();
    expect(sent.body.content).toContain(`cid:${img!.contentId}`);
    expect(sent.attachments.filter((a) => !a.isInline)).toHaveLength(0);
  });
});
