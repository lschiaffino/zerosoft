import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { markdownToEmailHtml, sendCrmEmail } from '@/lib/crm-email';
import { getEmailSignatureParts, setEmailSignature } from '@/lib/crm-email-signature';
import {
  keepOwnSignatureImages,
  pruneSignatureImages,
  saveSignatureImage,
  signatureInlineImages,
  SIGNATURE_IMAGE_MAX_BYTES,
  withoutMarkdownImages,
} from '@/lib/crm-email-signature-image';
import { fileRowForUrl } from '@/lib/files/store';
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE } from '@/lib/gmail';
import { upsertIntegration } from '@/lib/integrations';
import { saveUpload } from '@/lib/uploads';
import { makeUser } from './helpers';

/** PNG de 1×1 (datos inventados). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** PNG válido solo en su cabecera, del ancho y alto pedidos (para el tamaño con el que se muestra). */
function pngOf(width: number, height: number): Buffer {
  const b = Buffer.from(PNG);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

afterEach(() => vi.unstubAllGlobals());

/** Imagen en la firma de email (un logo), como la de HubSpot: viaja dentro del email y es de quien firma. */
describe('imagen en la firma de email', () => {
  it('se sube solo una imagen chica, y queda como archivo de la persona', async () => {
    const u = await makeUser('sigimg-up');
    const saved = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    expect(saved.url).toMatch(/^\/api\/files\/[\w-]+\/logo\.png$/);
    const row = await fileRowForUrl(saved.url);
    expect(row).toMatchObject({ workspace_id: u.id, user_id: u.id, access: 'user', mime: 'image/png', app: 'crm' });

    await expect(saveSignatureImage(u.id, u.id, { name: 'big.png', type: 'image/png', data: Buffer.alloc(SIGNATURE_IMAGE_MAX_BYTES + 1) })).rejects.toMatchObject({
      code: 'signature_image_too_large',
      status: 413,
    });
    await expect(saveSignatureImage(u.id, u.id, { name: 'doc.pdf', type: 'application/pdf', data: PNG })).rejects.toMatchObject({ code: 'signature_image_type' });
    await expect(saveSignatureImage(u.id, u.id, { name: 'logo.svg', type: 'image/svg+xml', data: PNG })).rejects.toMatchObject({ code: 'signature_image_type' });
    // Un tipo declarado de imagen con otra extensión no pasa por imagen.
    await expect(saveSignatureImage(u.id, u.id, { name: 'notas.txt', type: 'image/png', data: PNG })).rejects.toMatchObject({ code: 'signature_image_type' });
    await expect(saveSignatureImage(u.id, u.id, { name: 'vacia.png', type: 'image/png', data: Buffer.alloc(0) })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('al guardar la firma solo quedan las imágenes que esa persona subió para su firma', async () => {
    const u = await makeUser('sigimg-keep');
    const mate = await makeUser('sigimg-mate');
    const mine = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    // De un compañero del mismo workspace, de otro workspace, y un archivo propio que no es de la firma.
    const teammate = await saveSignatureImage(u.id, mate.id, { name: 'suyo.png', type: 'image/png', data: PNG });
    const foreign = await saveSignatureImage(mate.id, mate.id, { name: 'ajeno.png', type: 'image/png', data: PNG });
    const otherFile = await saveUpload('tasks', 'adjunto.png', 'image/png', PNG, { workspaceId: u.id, userId: u.id });

    const md = `**Ana**\n\n![logo](${mine.url})\n\n![a](${teammate.url}) ![b](${foreign.url}) ![c](${otherFile}) ![d](https://example.com/x.png)`;
    const kept = await keepOwnSignatureImages(u.id, u.id, md);
    expect(kept).toContain(`![logo](${mine.url})`);
    expect(kept).not.toContain(teammate.url);
    expect(kept).not.toContain(foreign.url);
    expect(kept).not.toContain(otherFile);
    expect(kept).not.toContain('example.com');
    expect(kept).toContain('a b c d');
    // Sin imágenes no cambia nada.
    expect(await keepOwnSignatureImages(u.id, u.id, '**Ana**')).toBe('**Ana**');

    // Hasta dos por firma: la tercera queda como su texto.
    const second = await saveSignatureImage(u.id, u.id, { name: 'foto.png', type: 'image/png', data: PNG });
    const third = await saveSignatureImage(u.id, u.id, { name: 'otra.png', type: 'image/png', data: PNG });
    const three = await keepOwnSignatureImages(u.id, u.id, `![1](${mine.url}) ![2](${second.url}) ![tres](${third.url})`);
    expect(three).toBe(`![1](${mine.url}) ![2](${second.url}) tres`);
  });

  it('una firma que es solo un logo se guarda; las imágenes que ya no usa se borran', async () => {
    const u = await makeUser('sigimg-prune');
    const old = await saveSignatureImage(u.id, u.id, { name: 'viejo.png', type: 'image/png', data: PNG });
    const logo = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    const record = await saveUpload('tasks', 'adjunto.png', 'image/png', PNG, { workspaceId: u.id, userId: u.id });
    const saved = await setEmailSignature(u.id, u.id, `![logo](${logo.url})`, 'md');
    expect(saved).toBe(`![logo](${logo.url})`);
    expect(await getEmailSignatureParts(u.id, u.id)).toEqual({ body: saved, format: 'md' });

    await pruneSignatureImages(u.id, u.id, saved);
    expect(await fileRowForUrl(old.url)).toBeNull();
    expect(await fileRowForUrl(logo.url)).not.toBeNull();
    // Lo que no es de la firma no se toca.
    expect(await fileRowForUrl(record)).not.toBeNull();
    // Sin firma, se van todas.
    await pruneSignatureImages(u.id, u.id, '');
    expect(await fileRowForUrl(logo.url)).toBeNull();
    expect(await fileRowForUrl(record)).not.toBeNull();
  });

  it('el HTML del email nombra la imagen por su Content-ID; cualquier otra imagen no sale', () => {
    const url = '/api/files/AAAAAAAAAAAAAAAAAAAAAA/logo.png';
    const html = markdownToEmailHtml(`Hi.\n\n**Ana**\n![logo](${url})\n\n![otra](/api/files/BBBBBBBBBBBBBBBBBBBBBB/x.png) ![ext](https://example.com/p.png)`, {
      tracking: false,
      inlineImages: [{ cid: 'sig1.abc@zerosoft', url, width: 120, height: 60 }],
    });
    expect(html).toContain('<img src="cid:sig1.abc@zerosoft"');
    expect(html).toContain('width="120"');
    expect(html).toContain('height="60"');
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).not.toContain('/api/files/');
    expect(html).not.toContain('example.com/p.png"></');
    expect(html).not.toContain('<img src="http');
    // Sin imágenes en línea, ninguna imagen sale (como siempre).
    expect(markdownToEmailHtml(`![logo](${url})`, { tracking: false })).not.toContain('<img');
  });

  it('el texto plano y lo que queda sin imágenes no nombran el archivo', () => {
    expect(withoutMarkdownImages('**Ana**\nSales\n![logo.png](/api/files/AAAAAAAAAAAAAAAAAAAAAA/logo.png)')).toBe('**Ana**\nSales');
    expect(withoutMarkdownImages('![l](/api/files/AAAAAAAAAAAAAAAAAAAAAA/l.png)\n\n**Ana**')).toBe('**Ana**');
    expect(withoutMarkdownImages('[link](https://example.com)')).toBe('[link](https://example.com)');
  });

  it('las imágenes para mandar: solo las propias, con sus bytes y el tamaño con el que se muestran', async () => {
    const u = await makeUser('sigimg-inline');
    const mate = await makeUser('sigimg-inline-mate');
    const wide = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: pngOf(960, 240) });
    const theirs = await saveSignatureImage(u.id, mate.id, { name: 'suyo.png', type: 'image/png', data: PNG });
    const images = await signatureInlineImages(u.id, u.id, `![logo](${wide.url})\n![x](${theirs.url})\n![again](${wide.url})`);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ url: wide.url, filename: 'logo.png', mimetype: 'image/png', width: 240, height: 60 });
    expect(images[0].cid).toMatch(/^sig1\.[\w-]+@zerosoft$/);
    expect(images[0].data.length).toBe(PNG.length);
    // La firma de otra persona no puede mandar mi imagen.
    expect(await signatureInlineImages(u.id, mate.id, `![logo](${wide.url})`)).toEqual([]);
    expect(await signatureInlineImages(mate.id, u.id, `![logo](${wide.url})`)).toEqual([]);
  });

  it('por Gmail viaja dentro del email (multipart/related) y lo registrado queda sin la imagen', async () => {
    const u = await makeUser('sigimg-gmail');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const logo = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    await setEmailSignature(u.id, u.id, `**Ana Seller**\n\n![logo.png](${logo.url})`, 'md');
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
          return json({ id: `sent-${raws.length}`, threadId: 'thr-1' });
        }
        return json({ id: `sent-${raws.length}`, threadId: 'thr-1', payload: { headers: [{ name: 'Message-ID', value: '<sent-1@mail.gmail.com>' }] } });
      }),
    );
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 'Plan', body: 'Hi.', bodyFormat: 'md', signature: true, tracking: false });
    if (!res.ok) throw new Error(res.error);
    expect(raws).toHaveLength(1);
    expect(raws[0]).toContain('multipart/related');
    const cid = /Content-ID: <(sig1\.[\w-]+@zerosoft)>/.exec(raws[0])?.[1];
    expect(cid).toBeTruthy();
    expect(raws[0]).toContain('Content-Disposition: inline; filename="logo.png"');
    const htmlPart = raws[0]
      .split(/\r\n--zs_[0-9a-f]+/)
      .find((p) => p.includes('Content-Type: text/html'))!
      .split('\r\n\r\n')[1]
      .replace(/\r\n/g, '');
    const html = Buffer.from(htmlPart, 'base64').toString('utf8');
    expect(html).toContain(`<img src="cid:${cid}"`);
    expect(html).toContain('<strong>Ana Seller</strong>');
    expect(html).not.toContain('/api/files/');

    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_md).toBe('Hi.\n\n**Ana Seller**');
    expect(row.body_text).toBe('Hi.\n\nAna Seller');
    expect(row.body_html).not.toContain('<img');
    expect(row.body_html).not.toContain('/api/files/');

    // Sin el tilde de la firma, ni firma ni imagen.
    const plain = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 'Plan', body: 'Hi.', bodyFormat: 'md', tracking: false });
    if (!plain.ok) throw new Error(plain.error);
    expect(raws[1]).not.toContain('multipart/related');
    expect(raws[1]).not.toContain('Content-ID');
  });

  it('por el remitente del sistema el email sale igual, con la imagen como adjunto en línea', async () => {
    const u = await makeUser('sigimg-system');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const logo = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    await setEmailSignature(u.id, u.id, `Ana Seller\n\n![logo.png](${logo.url})`, 'md');
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 'Plan', body: 'Hi.', bodyFormat: 'md', signature: true, tracking: false });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_text).toBe('Hi.\n\nAna Seller');
    expect(row.attachments ?? '').not.toContain('logo.png');
  });
});
