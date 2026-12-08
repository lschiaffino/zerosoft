/**
 * Inbox, confirmación de lectura en los correos que se mandan (lib/inbox/read-receipts.ts): apagada por defecto, se
 * prende por cuenta de Gmail (solo la dueña); prendida, lo que sale lleva el pixel y el hilo dice si se abrió. El pixel
 * es público, responde siempre el mismo GIF sin cache y no cuenta bots, precargas, repeticiones ni a quien lo mandó.
 * Cuenta de Gmail de prueba (INBOX_FAKE=1) y datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { emailParts } from '@/lib/inbox/email-format';
import { emailHtmlDocument } from '@/lib/inbox/email-html';
import { connectFakeGmail, fakeGmailSent, sendGmailReply, syncGmail } from '@/lib/inbox/gmail';
import { isOpenToken, newOpenToken, openPixelUrl, OWN_PIXEL_RE, recordOpen, withOpenPixel } from '@/lib/inbox/read-receipts';
import { hashedIp } from '@/lib/rate-limit';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

describe('el pixel y el HTML', () => {
  it('el token es al azar, de 32 caracteres, y la URL no lleva nada más', () => {
    const a = newOpenToken();
    const b = newOpenToken();
    expect(a).not.toBe(b);
    expect(isOpenToken(a)).toBe(true);
    expect(isOpenToken('x'.repeat(31))).toBe(false);
    expect(isOpenToken('../../etc/passwd'.padEnd(32, 'a'))).toBe(false);
    expect(openPixelUrl(a, 'https://zerosoft.ai')).toBe(`https://zerosoft.ai/api/inbox/o/${a}.gif`);
    expect(OWN_PIXEL_RE.test(openPixelUrl(a, 'https://zerosoft.ai'))).toBe(true);
  });

  it('con la opción, un correo sin formato igual sale con HTML (para el pixel); sin ella, sigue en texto', () => {
    expect(emailParts('Hola, te escribo por la reunión').html).toBeUndefined();
    const parts = emailParts('Hola, te escribo por la reunión', '', true);
    expect(parts.text).toBe('Hola, te escribo por la reunión');
    expect(parts.html).toContain('<p>Hola, te escribo por la reunión</p>');
    const tok = newOpenToken();
    const html = withOpenPixel(parts.html!, tok, 'https://zerosoft.ai');
    expect(html).toContain(`<img src="https://zerosoft.ai/api/inbox/o/${tok}.gif" width="1" height="1" alt=""`);
  });

  it('nuestro pixel citado en un correo recibido se muestra sin src (verlo acá no cuenta como apertura)', () => {
    const tok = newOpenToken();
    const doc = emailHtmlDocument(`<p>Gracias</p><blockquote><img src="https://zerosoft.ai/api/inbox/o/${tok}.gif" width="1" height="1"></blockquote><img src="https://example.test/logo.png">`);
    expect(doc).not.toContain(tok);
    expect(doc).toContain('https://example.test/logo.png');
  });
});

describe('confirmación de lectura de punta a punta (Gmail de prueba)', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    session.user = null;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-rr');
    const { getAccount } = await import('@/lib/inbox/core');
    const created = await connectFakeGmail(w.member.id);
    accountId = created.id;
    await syncGmail(await getAccount(w.member.id, created.id));
    const row = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, accountId)) as { id: string };
    threadId = row.id;
    vi.unstubAllEnvs();
  });

  async function patch(body: unknown) {
    const { PATCH } = await import('@/app/api/inbox/accounts/route');
    return PATCH(new Request('http://localhost/api/inbox/accounts', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  }

  async function reply(text: string): Promise<string> {
    const { getAccount, getThreadRow } = await import('@/lib/inbox/core');
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), text);
    const m = (await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND body LIKE ? ORDER BY sent_at DESC LIMIT 1').get(threadId, `${text}%`)) as { id: string };
    return m.id;
  }

  async function pixel(token: string, headers: Record<string, string> = {}) {
    const { GET } = await import('@/lib/routes/inbox/o/[file]/route');
    return GET(new Request(`http://localhost/api/inbox/o/${token}.gif`, { headers: { 'user-agent': BROWSER, ...headers } }), { params: Promise.resolve({ file: `${token}.gif` }) });
  }

  const receiptOf = async (messageId: string) => {
    const { listMessages } = await import('@/lib/inbox/core');
    return (await listMessages(w.member.id, threadId)).messages.find((m) => m.id === messageId)?.receipt;
  };

  it('apagada por defecto: el correo sale sin pixel y el hilo no muestra nada', async () => {
    const { accountDto, getAccount } = await import('@/lib/inbox/core');
    expect(accountDto(await getAccount(w.member.id, accountId)).readReceipts).toBe(false);
    const id = await reply('Sin confirmación de lectura');
    expect(fakeGmailSent().at(-1)?.html ?? '').not.toMatch(OWN_PIXEL_RE);
    expect(await receiptOf(id)).toBeUndefined();
  });

  it('solo la dueña la prende: anónimo 401; otro workspace, otra persona del equipo y el owner del workspace 404', async () => {
    expect((await patch({ id: accountId, readReceipts: true })).status).toBe(401);
    for (const who of [asOwner(w.stranger), asMember(w.owner, w.friend), asOwner(w.owner)]) {
      session.user = who;
      expect((await patch({ id: accountId, readReceipts: true })).status).toBe(404);
    }
    const { getAccount } = await import('@/lib/inbox/core');
    expect((await getAccount(w.member.id, accountId)).email_receipts).toBe(0);
  });

  it('prendida: el correo lleva el pixel, el hilo dice "sin abrir" y una apertura de verdad cuenta una vez', async () => {
    session.user = asMember(w.owner, w.member);
    const res = await patch({ id: accountId, readReceipts: true });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accounts: Array<{ id: string; readReceipts?: boolean; signature?: string }> };
    expect(body.accounts.find((a) => a.id === accountId)).toMatchObject({ readReceipts: true, signature: '' });

    vi.stubEnv('INBOX_FAKE', '1');
    const id = await reply('Con confirmación de lectura');
    const html = fakeGmailSent().at(-1)?.html ?? '';
    const token = /\/api\/inbox\/o\/([A-Za-z0-9_-]{32})\.gif/.exec(html)?.[1] ?? '';
    expect(token).not.toBe('');
    // En la URL va solo el token: nada de la persona, la cuenta, el hilo ni el mensaje.
    for (const secret of [w.member.id, accountId, threadId, id]) expect(html).not.toContain(secret);
    expect(await receiptOf(id)).toEqual({ opens: 0, firstOpenAt: null, lastOpenAt: null });

    // En los primeros segundos (scanner o precarga) no cuenta.
    expect(await recordOpen(token, { userAgent: BROWSER, ipHash: '' })).toBe('prefetch');
    // Pasaron unos minutos.
    await getDb().prepare('UPDATE inbox_email_opens SET sent_at = ? WHERE token = ?').run(new Date(Date.now() - 10 * 60_000).toISOString(), token);
    // Un bot no cuenta.
    expect(await recordOpen(token, { userAgent: 'curl/8.0', ipHash: '' })).toBe('bot');

    const first = await pixel(token, { 'x-forwarded-for': '203.0.113.7' });
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/gif');
    expect(first.headers.get('cache-control')).toContain('no-store');
    expect(first.headers.get('set-cookie')).toBeNull();
    const gif = Buffer.from(await first.arrayBuffer());
    expect(gif.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    const r1 = await receiptOf(id);
    expect(r1?.opens).toBe(1);
    expect(r1?.firstOpenAt).toBeTruthy();
    // La primera apertura avisa a quien lo mandó, con el link al hilo; nada a nadie más.
    const notices = async () =>
      (await getDb().prepare("SELECT user_id, type, href FROM notifications WHERE source_type = 'inbox_email' AND source_id = ?").all(id)) as Array<{ user_id: string; type: string; href: string }>;
    expect(await notices()).toEqual([{ user_id: w.member.id, type: 'email_activity', href: `/app/inbox?t=${encodeURIComponent(threadId)}` }]);

    // La misma apertura otra vez dentro del minuto: no suma.
    await pixel(token, { 'x-forwarded-for': '203.0.113.7' });
    expect((await receiptOf(id))?.opens).toBe(1);

    // Quien lo mandó, desde la IP desde la que lo mandó: no cuenta.
    await getDb().prepare('UPDATE inbox_email_opens SET sender_ip = ?, last_open_at = ? WHERE token = ?').run(hashedIp('198.51.100.9'), new Date(Date.now() - 5 * 60_000).toISOString(), token);
    expect(await recordOpen(token, { userAgent: BROWSER, ipHash: hashedIp('198.51.100.9') })).toBe('self');
    // Otra persona, más tarde: suma, y la primera apertura no cambia.
    expect(await recordOpen(token, { userAgent: BROWSER, ipHash: hashedIp('203.0.113.8') })).toBe('count');
    const r2 = await receiptOf(id);
    expect(r2?.opens).toBe(2);
    expect(r2?.firstOpenAt).toBe(r1?.firstOpenAt);
    // Las aperturas siguientes no vuelven a avisar.
    expect(await notices()).toHaveLength(1);
  });

  it('un token que no existe o mal formado: el mismo GIF, sin decir nada', async () => {
    const known = await pixel(newOpenToken());
    const bad = await pixel('nope');
    expect(known.status).toBe(200);
    expect(bad.status).toBe(200);
    expect(Buffer.from(await known.arrayBuffer())).toEqual(Buffer.from(await bad.arrayBuffer()));
    expect(await recordOpen(newOpenToken(), { userAgent: BROWSER, ipHash: '' })).toBe('unknown');
  });

  it('apagarla deja de poner el pixel; lo ya mandado conserva lo que se sabe', async () => {
    session.user = asMember(w.owner, w.member);
    expect((await patch({ id: accountId, readReceipts: false })).status).toBe(200);
    vi.stubEnv('INBOX_FAKE', '1');
    await reply('Otra vez sin confirmación');
    expect(fakeGmailSent().at(-1)?.html ?? '').not.toMatch(OWN_PIXEL_RE);
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_email_opens WHERE owner_id = ?').get(w.member.id)) as { n: number };
    expect(Number(n.n)).toBe(1);
  });

  it('por correo: receipts prende el pixel con la cuenta apagada y lo apaga con la cuenta prendida, sin tocar la opción', async () => {
    const { getAccount, getThreadRow } = await import('@/lib/inbox/core');
    const { wantsReceipts } = await import('@/lib/inbox/email-provider');
    expect(wantsReceipts({ email_receipts: 0 })).toBe(false);
    expect(wantsReceipts({ email_receipts: 1 })).toBe(true);
    expect(wantsReceipts({ email_receipts: 0 }, { receipts: true })).toBe(true);
    expect(wantsReceipts({ email_receipts: 1 }, { receipts: false })).toBe(false);

    vi.stubEnv('INBOX_FAKE', '1');
    const send = async (receipts: boolean) =>
      sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), `Por correo ${receipts}`, [], { receipts });
    // La cuenta quedó apagada (el caso anterior): este correo la pide igual.
    await send(true);
    expect(fakeGmailSent().at(-1)?.html ?? '').toMatch(OWN_PIXEL_RE);
    expect((await getAccount(w.member.id, accountId)).email_receipts).toBe(0);
    // La cuenta prendida: este correo sale sin pixel, y la opción sigue prendida.
    session.user = asMember(w.owner, w.member);
    expect((await patch({ id: accountId, readReceipts: true })).status).toBe(200);
    vi.stubEnv('INBOX_FAKE', '1');
    await send(false);
    expect(fakeGmailSent().at(-1)?.html ?? '').not.toMatch(OWN_PIXEL_RE);
    expect((await getAccount(w.member.id, accountId)).email_receipts).toBe(1);
  });
});
