/**
 * Inbox, correo con formato completo (rich-email): subrayado, tachado y citas en el texto y en el HTML que sale;
 * imágenes pegadas o arrastradas dentro del correo (![nombre](/api/files/…)) que salen en Gmail como multipart/related
 * con Content-ID y en Graph como adjunto en línea (isInline + contentId); el correo enviado guarda su HTML y se ve con
 * sus imágenes. Solo imágenes propias, PNG/JPEG/GIF/WebP. Gmail de prueba y Graph simulado. Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { buildMime, inlinePartIds } from '@/lib/gmail';
import { EMAIL_INLINE_IMAGES_MAX, emailHtml, emailParts, emailPlain, hasFormatting, inlineImagesIn } from '@/lib/inbox/email-format';
import { applyEmailFormat, inlineImageMarker } from '@/components/inbox/email-format-ui';
import { composeGmail, connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { composeOutlook } from '@/lib/inbox/outlook-send';
import { completeOutlookConnect } from '@/lib/inbox/outlook';
import { getAccount, listMessages } from '@/lib/inbox/core';
import { emailHtmlDocument } from '@/lib/inbox/email-html';
import { fileRowForUrl } from '@/lib/files/store';
import { saveUpload } from '@/lib/uploads';
import { fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

/** Un PNG de 1×1 de verdad. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const FILE = (n: number) => `/api/files/${'a'.repeat(21)}${String.fromCharCode(97 + n)}/captura-${n}.png`;

describe('subrayado, tachado y citas', () => {
  it('++subrayado++ y ~~tachado~~ como palabra; "C++ y C++" no cambia', () => {
    const html = emailHtml('es ++importante++ y ~~viejo~~');
    expect(html).toContain('<u>importante</u>');
    expect(html).toContain('<s>viejo</s>');
    expect(emailHtml('C++ y C++ son lo mismo')).not.toContain('<u>');
    expect(emailPlain('es ++importante++ y ~~viejo~~')).toBe('es importante y viejo');
    expect(hasFormatting('es ++importante++')).toBe(true);
  });

  it('citas: renglones con "> " juntos en un blockquote, con formato adentro y todo escapado', () => {
    const html = emailHtml('Hola\n> lo que dijiste\n> con **negrita** <b>x</b>\nmi respuesta');
    expect(html).toContain('<p>Hola</p><blockquote');
    expect(html).toContain('lo que dijiste<br>con <strong>negrita</strong> &lt;b&gt;x&lt;/b&gt;</blockquote><p>mi respuesta</p>');
    expect(html.match(/<blockquote/g)).toHaveLength(1);
    // El texto plano conserva el "> " (así se cita en texto).
    expect(emailPlain('> cita')).toBe('> cita');
    expect(hasFormatting('> cita')).toBe(true);
    expect(hasFormatting('a > b')).toBe(false);
  });

  it('los botones arman y sacan las marcas', () => {
    expect(applyEmailFormat('hola mundo', 5, 10, 'underline')).toEqual({ text: 'hola ++mundo++', start: 7, end: 12 });
    expect(applyEmailFormat('hola ++mundo++', 7, 12, 'underline').text).toBe('hola mundo');
    expect(applyEmailFormat('hola mundo', 0, 4, 'strike').text).toBe('~~hola~~ mundo');
    expect(applyEmailFormat('uno\ndos', 0, 7, 'quote').text).toBe('> uno\n> dos');
    expect(applyEmailFormat('> uno\n> dos', 0, 11, 'quote').text).toBe('uno\ndos');
  });
});

describe('imágenes dentro del correo', () => {
  it('la marca sale como <img src="cid:…">; en el texto plano, [nombre]', () => {
    const text = `Mirá:\n${inlineImageMarker('captura.png', FILE(1))}\nlisto`;
    const parts = emailParts(text);
    expect(parts.images).toEqual([{ url: FILE(1), alt: 'captura.png', cid: 'image1.zs@zerosoft' }]);
    expect(parts.html).toContain('<img src="cid:image1.zs@zerosoft" alt="captura.png" style="max-width:100%;height:auto">');
    expect(parts.text).toBe('Mirá:\n[captura.png]\nlisto');
  });

  it('solo archivos subidos: una URL de afuera o rara no es imagen; la misma imagen dos veces usa un solo cid', () => {
    expect(emailHtml('![x](https://example.test/a.png)')).not.toContain('<img');
    expect(emailHtml('![x](/api/files/../../etc/passwd)')).not.toContain('<img');
    expect(emailHtml('![x" onerror="alert(1)](/api/files/aaaaaaaaaaaaaaaaaaaaab/a.png)')).not.toContain('onerror="');
    const twice = `${inlineImageMarker('a', FILE(1))}\n${inlineImageMarker('a', FILE(1))}`;
    expect(inlineImagesIn(twice)).toHaveLength(1);
    expect(emailHtml(twice).match(/cid:image1\.zs@zerosoft/g)).toHaveLength(2);
    expect(inlineImageMarker('a]b\n[c', FILE(1))).toBe(`![a b c](${FILE(1)})`);
  });

  it(`hasta ${EMAIL_INLINE_IMAGES_MAX}: las que siguen quedan como [nombre]`, () => {
    const text = Array.from({ length: EMAIL_INLINE_IMAGES_MAX + 2 }, (_, i) => inlineImageMarker(`i${i}`, FILE(i))).join('\n');
    expect(inlineImagesIn(text)).toHaveLength(EMAIL_INLINE_IMAGES_MAX);
    const html = emailHtml(text);
    expect(html.match(/<img /g)).toHaveLength(EMAIL_INLINE_IMAGES_MAX);
    expect(html).toContain(`[i${EMAIL_INLINE_IMAGES_MAX + 1}]`);
  });

  it('MIME: multipart/related con el HTML y cada imagen con su Content-ID; con adjuntos, dentro del mixed', () => {
    const inline = [{ cid: 'image1.zs@zerosoft', filename: 'captura.png', mimetype: 'image/png', data: PNG }];
    const mime = buildMime({ from: 'yo@example.test', to: 'ana@example.test', subject: 's', text: 't', html: '<p><img src="cid:image1.zs@zerosoft"></p>', inline });
    const head = mime.slice(0, mime.indexOf('\r\n\r\n'));
    expect(head).toMatch(/Content-Type: multipart\/related; boundary="zs_[a-f0-9]+"/);
    expect(mime).toContain('Content-Type: multipart/alternative');
    expect(mime).toContain('Content-ID: <image1.zs@zerosoft>');
    expect(mime).toContain('Content-Disposition: inline; filename="captura.png"');
    const mixed = buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't', html: '<p>h</p>', inline, attachments: [{ filename: 'a.pdf', mimetype: 'application/pdf', data: Buffer.from('pdf') }] });
    expect(mixed.slice(0, mixed.indexOf('\r\n\r\n'))).toContain('multipart/mixed');
    expect(mixed.indexOf('multipart/related')).toBeLessThan(mixed.indexOf('filename="a.pdf"'));
    // Un cid con saltos o <> no rompe el encabezado.
    expect(buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't', html: 'h', inline: [{ ...inline[0], cid: 'x>\r\nBcc: z@x.test' }] })).not.toContain('\r\nBcc: z');
    expect(inlinePartIds(2, false)).toEqual(['1', '2']);
    expect(inlinePartIds(2, true)).toEqual(['0.1', '0.2']);
    // Sin imágenes, como siempre.
    expect(buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't', html: 'h' })).not.toContain('multipart/related');
  });
});

describe('mandar con imágenes', () => {
  let w: AccessWorkspace;
  let gmailId = '';
  let outlookId = '';

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('MS_GRAPH_FAKE', '1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-rich');
    gmailId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, gmailId));
    outlookId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    vi.unstubAllEnvs();
  });

  const upload = (name: string, data: Buffer = PNG, type = 'image/png', userId = w.member.id) => saveUpload('inbox', name, type, data, { workspaceId: w.owner.id, userId });

  it('Gmail: sale con la imagen en línea, guarda el HTML para verlo en el hilo y borra la copia subida', async () => {
    const url = await upload('captura.png');
    const t = await composeGmail(await getAccount(w.member.id, gmailId), { to: 'dana@example.test', subject: 'Captura', text: `Mirá ++esto++:\n${inlineImageMarker('captura.png', url)}` });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.inline).toEqual([{ cid: 'image1.zs@zerosoft', filename: url.slice(url.lastIndexOf('/') + 1), mimetype: 'image/png', size: PNG.length }]);
    expect(sent.html).toContain('src="cid:image1.zs@zerosoft"');
    expect(sent.html).toContain('<u>esto</u>');
    expect(sent.text).toContain('[captura.png]');
    const own = (await getDb().prepare('SELECT m.id, m.meta, h.html FROM inbox_messages m JOIN inbox_email_html h ON h.message_id = m.id WHERE m.thread_id = ? AND m.from_me = 1').get(t.id)) as { id: string; meta: string; html: string };
    expect(JSON.parse(own.meta).inline).toEqual([{ part: '1', name: url.slice(url.lastIndexOf('/') + 1), type: 'image/png', size: PNG.length, cid: 'image1.zs@zerosoft' }]);
    expect(own.html).toContain('cid:image1.zs@zerosoft');
    expect(await fileRowForUrl(url)).toBeFalsy();
    // El hilo lo marca con HTML (un correo mío con HTML propio); los otros míos, no.
    const page = await listMessages(w.member.id, t.id, { merge: false });
    expect(page.messages.find((m) => m.id === own.id)).toMatchObject({ hasHtml: true, meta: { ownHtml: true } });

    // El hilo lo muestra con la imagen (la cuenta de prueba devuelve el PNG de ejemplo).
    session.user = asMember(w.owner, w.member);
    vi.stubEnv('INBOX_FAKE', '1');
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    const res = await GET(new Request(`http://localhost/api/inbox/media/${own.id}?html=1`), { params: Promise.resolve({ id: own.id }) });
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/<img [^>]*src="data:image\/png;base64,/);
  });

  it('Gmail: un archivo que no es imagen, o de otra persona, no sale', async () => {
    const before = fakeGmailSent().length;
    const pdf = await upload('doc.png', Buffer.from('%PDF-1.4'), 'image/png');
    await expect(composeGmail(await getAccount(w.member.id, gmailId), { to: 'dana@example.test', subject: 's', text: inlineImageMarker('doc', pdf) })).rejects.toMatchObject({ code: 'inline_image_invalid' });
    const other = await upload('ajena.png', PNG, 'image/png', w.friend.id);
    await expect(composeGmail(await getAccount(w.member.id, gmailId), { to: 'dana@example.test', subject: 's', text: inlineImageMarker('x', other) })).rejects.toMatchObject({ code: 'attachment_gone' });
    expect(fakeGmailSent().length).toBe(before);
    expect(await fileRowForUrl(other)).toBeTruthy();
  });

  it('Outlook: la imagen va como adjunto en línea con su contentId y el hilo la encuentra', async () => {
    const url = await upload('logo.png');
    const t = await composeOutlook(await getAccount(w.member.id, outlookId), { to: 'eli@example.test', subject: 'Logo', text: `> cita\n${inlineImageMarker('logo.png', url)}` });
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.body?.content).toContain('src="cid:image1.zs@zerosoft"');
    expect(sent.body?.content).toContain('<blockquote');
    const att = sent.attachments.find((a) => a.isInline)!;
    expect(att).toMatchObject({ contentId: 'image1.zs@zerosoft', contentType: 'image/png', size: PNG.length });
    const own = (await getDb().prepare('SELECT meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { meta: string };
    expect(JSON.parse(own.meta).inline).toEqual([{ part: att.id, name: url.slice(url.lastIndexOf('/') + 1), type: 'image/png', size: PNG.length, cid: 'image1.zs@zerosoft' }]);
    expect(await fileRowForUrl(url)).toBeFalsy();
  });

  it('el documento del correo: la imagen cid: entra como data:, el resto del HTML se limpia', () => {
    const doc = emailHtmlDocument('<p>hola<script>alert(1)</script><img src="cid:image1.zs@zerosoft" onerror="x()"></p>', new Map([['image1.zs@zerosoft', 'data:image/png;base64,AAAA']]));
    expect(doc).toContain('src="data:image/png;base64,AAAA"');
    expect(doc).not.toContain('<script');
    expect(doc).not.toContain('onerror');
  });
});
