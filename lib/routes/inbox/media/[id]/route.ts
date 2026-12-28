import { NextResponse } from 'next/server';
import { getAccount, getMessageRow, getThreadRow } from '@/lib/inbox/core';
import { iJson, withOwner } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { getDb } from '@/lib/db';
import { isPdf, validDocThumb, validPages } from '@/lib/wa-doc-thumb';
import { linkHqBytes, type StoredLink } from '@/lib/wa-link-thumb';
import { inboxMedia } from '@/lib/inbox/media-store';
import { rangedResponse } from '@/lib/byte-range';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/(ogg|mpeg|mp4|aac|webm|wav)|video\/(mp4|webm))$/;

/**
 * Archivo de un mensaje de WhatsApp (foto, audio, video, documento): la copia guardada o, la primera vez, bajado del
 * servidor. Con ?att=<n>, el adjunto n de un correo de Gmail.
 *
 * Lo pide la dueña del Inbox o alguien con el hilo compartido hoy (lib/inbox/team.ts mediaOwnerFor): el permiso se
 * mira en cada pedido y, para quien lo recibió, la respuesta no queda en la caché del navegador, así que dejar de
 * compartir corta también los archivos.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const thumbOnly = new URL(req.url).searchParams.get('thumb') === '1';
  return withOwner(async (viewer) => {
    // Lo propio, como siempre (una lectura); si no es suyo, si lo tiene compartido.
    let owner = viewer;
    let shared = false;
    let msg = await getMessageRow(viewer, id).catch((err: unknown) => {
      if (err instanceof InboxError && err.status === 404) return null;
      throw err;
    });
    if (!msg) {
      const { mediaOwnerFor } = await import('@/lib/inbox/team');
      ({ owner, shared } = await mediaOwnerFor(viewer, id));
      msg = await getMessageRow(owner, id);
    }
    const cache = (own: string) => (shared ? 'private, no-store' : own);
    // ?link=1: la imagen grande de la vista previa del link (la bajó el servidor al llegar el mensaje).
    if (new URL(req.url).searchParams.get('link') === '1') {
      let link: StoredLink | undefined;
      try {
        link = msg.meta ? ((JSON.parse(msg.meta) as { link?: StoredLink }).link ?? undefined) : undefined;
      } catch {
        link = undefined;
      }
      const img = linkHqBytes(link);
      if (!img) throw new InboxError('not_found', 404);
      return new NextResponse(new Uint8Array(img.bytes), {
        headers: { 'content-type': img.type, 'cache-control': cache('private, max-age=86400'), 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" },
      });
    }
    // ?thumb=1: la miniatura que mandó WhatsApp (sin bajar el archivo), para la lista y lo compartido.
    if (thumbOnly) {
      let thumb = '';
      try {
        thumb = msg.meta ? String((JSON.parse(msg.meta) as { thumb?: string }).thumb ?? '') : '';
      } catch {
        thumb = '';
      }
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(thumb);
      if (!m) throw new InboxError('not_found', 404);
      return new NextResponse(new Uint8Array(Buffer.from(m[1], 'base64')), {
        headers: { 'content-type': 'image/jpeg', 'cache-control': cache('private, max-age=86400'), 'x-content-type-options': 'nosniff' },
      });
    }
    const thread = await getThreadRow(owner, msg.thread_id);
    // ?html=1: el HTML de un correo recibido, como documento aislado (sin scripts ni formularios, sin cargas de afuera;
    // las imágenes remotas solo con ?images=1). Lo muestra un iframe con sandbox (lib/inbox/email-html.ts).
    if (new URL(req.url).searchParams.get('html') === '1') {
      if (thread.channel !== 'gmail') throw new InboxError('not_found', 404);
      const { cidsIn, emailHtmlCsp, emailHtmlDocument, getEmailHtml, inlineCidImages, INLINE_IMAGES_DEADLINE_MS } = await import('@/lib/inbox/email-html');
      const html = await getEmailHtml(owner, msg.id);
      if (html === null) throw new InboxError('not_found', 404);
      const images = new URL(req.url).searchParams.get('images') === '1';
      // Las imágenes del propio correo (cid:, como una firma) van dentro del documento: se piden a Gmail con la cuenta
      // de este correo, de la dueña (getThreadRow ya filtró por ella).
      // Con un tope de tiempo: si Gmail tarda, el correo sale igual (sin esas imágenes, con su texto alternativo).
      const cids = cidsIn(html);
      let inline = new Map<string, string>();
      if (cids.length && msg.external_id) {
        const gmailId = msg.external_id;
        const load = async () => {
          const { emailCidRefsOf } = await import('@/lib/inbox/gmail');
          const { emailProvider } = await import('@/lib/inbox/email-provider');
          const refs = emailCidRefsOf(msg.meta);
          if (!refs.length) return new Map<string, string>();
          const account = await getAccount(owner, thread.account_id);
          return inlineCidImages(cids, refs, (wanted) => emailProvider(account).inlineImages(account, gmailId, wanted));
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<Map<string, string>>((resolve) => (timer = setTimeout(() => resolve(new Map()), INLINE_IMAGES_DEADLINE_MS)));
        inline = await Promise.race([load().catch(() => new Map<string, string>()), late]);
        clearTimeout(timer);
      }
      return new NextResponse(emailHtmlDocument(html, inline), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': emailHtmlCsp(images),
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'cache-control': 'private, no-store',
          'cross-origin-resource-policy': 'same-origin',
        },
      });
    }
    // ?att=<n>: el adjunto n de un correo de Gmail. Se pide a Gmail con la cuenta de ese correo y siempre se baja
    // (nunca se muestra en la página); uno más grande que lo que devuelve una función se abre en Gmail.
    const att = new URL(req.url).searchParams.get('att');
    if (att !== null) {
      if (thread.channel !== 'gmail' || !/^\d{1,2}$/.test(att) || !msg.external_id) throw new InboxError('not_found', 404);
      const { emailAttachmentOf, EMAIL_ATTACHMENT_MAX_BYTES } = await import('@/lib/inbox/gmail');
      const { emailProvider } = await import('@/lib/inbox/email-provider');
      const ref = emailAttachmentOf(msg.meta, Number(att));
      if (!ref) throw new InboxError('not_found', 404);
      const account = await getAccount(owner, thread.account_id);
      // Uno grande se abre en Gmail o en Outlook en la web, con la cuenta del correo.
      const provider = emailProvider(account);
      const webUrl = () => provider.webUrl(account, thread.external_id, msg.external_id!);
      // Quien tiene el hilo compartido no entra a la cuenta de correo de la dueña: uno grande no se le abre.
      const tooBig = async () => (shared ? iJson({ error: 'too_large' }, 413) : NextResponse.redirect(await webUrl(), 302));
      if (ref.size > EMAIL_ATTACHMENT_MAX_BYTES) return tooBig();
      const bytes = await provider.attachmentBytes(account, msg.external_id, ref);
      if (bytes.length > EMAIL_ATTACHMENT_MAX_BYTES) return tooBig();
      const filename = ref.name.replace(/[^\w.-]+/g, '_').slice(0, 120) || 'file';
      return new NextResponse(new Uint8Array(bytes), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(Array.from(ref.name).slice(0, 200).join(''))}`,
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; sandbox",
          'cache-control': 'private, no-store',
        },
      });
    }
    if (thread.channel !== 'whatsapp' || !msg.media_ref) throw new InboxError('not_found', 404);
    const account = await getAccount(owner, thread.account_id);
    // La copia guardada si está; si no, se baja del servidor de WhatsApp y se guarda (lib/inbox/media-store.ts).
    const file = await inboxMedia(account, owner, msg);
    const mime = (file.mimetype || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const inline = INLINE.test(mime);
    const name = (file.filename || msg.media_name || 'file').replace(/[^\w.-]+/g, '_').slice(0, 120);
    // Con Range (206): el audio y el video se pueden adelantar, y Safari los reproduce. Los rangos salen de la copia
    // guardada (no se vuelve a pedir el archivo al servidor de WhatsApp).
    const res = rangedResponse(req, file.data, {
      'content-type': inline ? mime : 'application/octet-stream',
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': cache('private, max-age=3600'),
    });
    return new NextResponse(res.body, { status: res.status, headers: res.headers });
  });
}

/**
 * Guarda la vista previa de la primera página de un PDF (la dibujó el
 * navegador de quien lo vio primero): un JPEG chico validado por sus bytes,
 * solo en un PDF que todavía no tiene. Después llega con el mensaje.
 */
export async function PUT(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { thumb?: unknown; pages?: unknown } | null;
  return withOwner(async (owner) => {
    const msg = await getMessageRow(owner, id);
    let meta: Record<string, unknown> = {};
    try {
      meta = msg.meta ? (JSON.parse(msg.meta) as Record<string, unknown>) : {};
    } catch {
      meta = {};
    }
    const thumb = validDocThumb(body?.thumb);
    if (!thumb || msg.media_type !== 'document' || !isPdf(String(meta.mime ?? ''), msg.media_name)) throw new InboxError('invalid_input', 400);
    if (!meta.thumb) {
      const pages = validPages(body?.pages);
      await getDb()
        .prepare('UPDATE inbox_messages SET meta = ? WHERE id = ? AND owner_id = ?')
        .run(JSON.stringify({ ...meta, thumb, ...(pages && !meta.pages ? { pages } : {}) }), msg.id, owner);
    }
    return NextResponse.json({ ok: true });
  });
}
