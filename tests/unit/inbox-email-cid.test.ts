/**
 * Inbox, imágenes del propio correo (src="cid:…", como la firma): la sincronización guarda su Content-ID, el documento
 * aislado las lleva dentro como data: (sin "Cargar imágenes" y sin abrir la política ni el sandbox), solo si sus bytes
 * son PNG, JPEG, GIF o WebP y entran en el tamaño; la que no, queda sin src. Solo la dueña ve el correo. Cuenta de
 * Gmail de prueba (INBOX_FAKE=1) y datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { parseGmailMessage } from '@/lib/gmail';
import { cidsIn, emailHtmlCsp, emailHtmlDocument, imageTypeOf, inlineCidImages, INLINE_DOCUMENT_CHARS, INLINE_IMAGE_MAX_BYTES, INLINE_IMAGES_TOTAL_BYTES } from '@/lib/inbox/email-html';
import { connectFakeGmail, emailCidRefsOf, syncGmail } from '@/lib/inbox/gmail';
import { getAccount } from '@/lib/inbox/core';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ', 'latin1')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');

describe('qué imágenes del correo', () => {
  it('encuentra los cid: del HTML, sin repetir y en minúsculas', () => {
    expect(cidsIn('<img src="cid:Firma@Banco.test"><img SRC=cid:logo%40x.test><img src=\'cid:firma@banco.test\'><img src="https://a.test/x.png">')).toEqual(['firma@banco.test', 'logo@x.test']);
    expect(cidsIn('<p>sin imágenes</p>')).toEqual([]);
  });

  it('el tipo sale de los bytes: PNG, JPEG, GIF y WebP sí; SVG o texto no', () => {
    expect([PNG, JPEG, GIF, WEBP].map(imageTypeOf)).toEqual(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
    expect(imageTypeOf(SVG)).toBeNull();
    expect(imageTypeOf(Buffer.from('hola'))).toBeNull();
  });

  it('la sincronización guarda el Content-ID; una imagen sin nombre de archivo va aparte (no ocupa lugar de adjunto)', () => {
    const b64 = (s: string) => Buffer.from(s).toString('base64url');
    const parsed = parseGmailMessage({
      id: 'm1',
      threadId: 't1',
      payload: {
        mimeType: 'multipart/related',
        headers: [{ name: 'Subject', value: 'Hola' }],
        parts: [
          { partId: '0', mimeType: 'text/html', body: { data: b64('<img src="cid:firma@x.test">') } },
          { partId: '1', mimeType: 'image/png', filename: 'firma.png', headers: [{ name: 'Content-ID', value: '<Firma@X.test>' }], body: { attachmentId: 'a1', size: 70 } },
          { partId: '2', mimeType: 'image/gif', headers: [{ name: 'Content-Id', value: '<sello@x.test>' }], body: { attachmentId: 'a2', size: 40 } },
          { partId: '3', mimeType: 'application/pdf', filename: 'factura.pdf', body: { attachmentId: 'a3', size: 900 } },
        ],
      },
    });
    expect(parsed.attachments).toEqual([
      { part: '1', name: 'firma.png', type: 'image/png', size: 70, cid: 'firma@x.test' },
      { part: '3', name: 'factura.pdf', type: 'application/pdf', size: 900 },
    ]);
    expect(parsed.inline).toEqual([{ part: '2', name: 'image.gif', type: 'image/gif', size: 40, cid: 'sello@x.test' }]);
    // Las dos se pueden usar en el HTML; un adjunto sin Content-ID, no.
    const meta = JSON.stringify({ attachments: parsed.attachments, inline: parsed.inline });
    expect(emailCidRefsOf(meta).map((r) => r.cid)).toEqual(['firma@x.test', 'sello@x.test']);
  });
});

describe('las imágenes dentro del documento', () => {
  const ref = (cid: string, size = 70) => ({ part: `p-${cid}`, cid, size });
  /** Gmail de prueba: devuelve los bytes de cada parte pedida (la que no está, falló). */
  const gmail = (bytes: Record<string, Buffer>) => async (refs: Array<{ part: string; cid?: string }>) => new Map(refs.filter((r) => bytes[r.cid!]).map((r) => [r.part, bytes[r.cid!]] as const));

  it('van como data: con el tipo de sus bytes; la que no es imagen, falla o no está, afuera', async () => {
    const map = await inlineCidImages(['a@x', 'b@x', 'c@x', 'd@x', 'e@x'], [ref('a@x'), ref('b@x'), ref('c@x'), ref('e@x')], gmail({ 'a@x': PNG, 'b@x': SVG, 'c@x': GIF }));
    expect([...map.keys()]).toEqual(['a@x', 'c@x']);
    expect(map.get('a@x')).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    expect(map.get('c@x')!.startsWith('data:image/gif;base64,')).toBe(true);
    // Gmail que no contesta: ninguna, sin romper el correo.
    expect((await inlineCidImages(['a@x'], [ref('a@x')], async () => Promise.reject(new Error('caído')))).size).toBe(0);
  });

  it('respeta el tamaño de cada una y el total', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(INLINE_IMAGE_MAX_BYTES)]);
    expect((await inlineCidImages(['a@x'], [ref('a@x', 10)], gmail({ 'a@x': big }))).size).toBe(0);
    let asked = 0;
    const counting = async (refs: Array<{ part: string }>) => ((asked += refs.length), new Map<string, Buffer>());
    expect((await inlineCidImages(['a@x'], [ref('a@x', INLINE_IMAGE_MAX_BYTES + 1)], counting)).size).toBe(0);
    expect(asked).toBe(0);
    const near = Buffer.concat([PNG, Buffer.alloc(INLINE_IMAGE_MAX_BYTES - PNG.length - 10)]);
    const cids = ['a@x', 'b@x', 'c@x', 'd@x'];
    const many = await inlineCidImages(cids, cids.map((c) => ref(c)), gmail(Object.fromEntries(cids.map((c) => [c, near]))));
    expect(many.size).toBe(Math.floor(INLINE_IMAGES_TOTAL_BYTES / near.length));
  });

  it('una imagen repetida en muchos <img> no arma una respuesta enorme: cada uso cuenta', () => {
    const data = `data:image/png;base64,${'A'.repeat(400_000)}`;
    const doc = emailHtmlDocument('<img src="cid:a@x">'.repeat(5_000), new Map([['a@x', data]]));
    const used = doc.split(data).length - 1;
    expect(used).toBe(Math.floor(INLINE_DOCUMENT_CHARS / data.length));
    expect(doc.length).toBeLessThan(INLINE_DOCUMENT_CHARS + 200_000);
    expect(doc).not.toContain('cid:');
  });

  it('el documento cambia cid: por su data:; una sin imagen queda sin src; la política no cambia', () => {
    const inline = new Map([['firma@x.test', `data:image/png;base64,${PNG.toString('base64')}`]]);
    const doc = emailHtmlDocument('<img src="cid:Firma@X.test" alt="Firma"><img src="cid:otra@x.test" alt="Otra">', inline);
    expect(doc).toContain(`<img alt="Firma" src="data:image/png;base64,${PNG.toString('base64')}" />`);
    expect(doc).toContain('<img alt="Otra" />');
    expect(doc).not.toContain('cid:');
    expect(emailHtmlCsp(false)).toContain('img-src data:;');
  });
});

describe('Inbox: la firma del correo del banco, solo a la dueña', () => {
  let w: AccessWorkspace;
  let htmlId = '';
  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-cid');
    const created = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, created.id));
    htmlId = String(((await getDb().prepare("SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.external_id = 'fake-t2'").get(w.member.id)) as { id: string }).id);
  }, 60_000);
  afterEach(() => {
    session.user = null;
  });

  async function get(id: string) {
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    return GET(new Request(`http://localhost/api/inbox/media/${id}?html=1`), { params: Promise.resolve({ id }) });
  }

  it('la sincronización guardó su Content-ID', async () => {
    const meta = ((await getDb().prepare('SELECT meta FROM inbox_messages WHERE id = ?').get(htmlId)) as { meta: string }).meta;
    expect(emailCidRefsOf(meta)).toEqual([expect.objectContaining({ name: 'firma.png', cid: 'firma@banco.example.test' })]);
  });

  it('anónimo 401; otra persona, otro workspace y el owner del workspace 404; la dueña ve la firma dentro, sin abrir la política', async () => {
    expect((await get(htmlId)).status).toBe(401);
    for (const user of [asMember(w.owner, w.friend), asOwner(w.stranger), asOwner(w.owner)]) {
      session.user = user;
      expect((await get(htmlId)).status).toBe(404);
    }
    session.user = asMember(w.owner, w.member);
    const res = await get(htmlId);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(emailHtmlCsp(false));
    const body = await res.text();
    expect(body).toMatch(new RegExp(`<img (?=[^>]*alt="Firma del banco")(?=[^>]*src="data:image/png;base64,${PNG.toString('base64').replace(/[+/=]/g, (c) => `\\${c}`)}")[^>]*>`));
    expect(body).not.toContain('cid:');
    // La imagen de afuera sigue igual: la bloquea la política hasta "Cargar imágenes".
    expect(body).toContain('src="https://img.example.test/logo.png"');
  });
});
