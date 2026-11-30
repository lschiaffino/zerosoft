/**
 * Inbox (WhatsApp): manda un archivo al servidor. Chico por el pedido (con avance), grande directo al storage y
 * después la URL. Lo usan el envío con red (./media-send.tsx) y la cola sin conexión (./outbox.ts).
 */
import type { MessageDto } from '@/lib/inbox/types';
import { withTimeout } from '@/lib/conditional-fetch';
import { MEDIA_SEND_TIMEOUT_MS, inboxQueue } from './pending';

/** Lo que entra en un pedido (como lib/inbox/wa-media.ts); más grande va directo a Blob. */
export const INLINE_MAX = 4 * 1024 * 1024;

export type Sent = { messages: MessageDto[] };

/**
 * Manda un archivo: chico por el pedido (con avance), grande por Blob y después la URL. Siempre por la cola del chat
 * y con su clientId (el mismo si se vuelve a mandar desde la bandeja: un reintento no lo duplica).
 */
export async function sendOne(
  threadId: string,
  f: { file: Blob; name: string; caption?: string; mentions?: string[]; kind?: string; duration?: number; replyTo?: string; clientId?: string },
  onProgress: (p: number) => void,
): Promise<Sent> {
  if (f.file.size <= INLINE_MAX) {
    return inboxQueue(threadId)(() => new Promise<Sent>((resolve, reject) => {
      const form = new FormData();
      form.append('file', f.file, f.name);
      if (f.caption) form.append('caption', f.caption);
      if (f.caption && f.mentions?.length) form.append('mentions', JSON.stringify(f.mentions));
      if (f.kind) form.append('kind', f.kind);
      if (f.duration) form.append('duration', String(f.duration));
      if (f.replyTo) form.append('replyTo', f.replyTo);
      if (f.clientId) form.append('clientId', f.clientId);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/inbox/threads/${threadId}/media`);
      xhr.timeout = MEDIA_SEND_TIMEOUT_MS;
      xhr.ontimeout = () => reject(new Error('network'));
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let data: Partial<Sent> & { error?: string } = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          // Sin JSON: error genérico.
        }
        if (xhr.status >= 200 && xhr.status < 300 && data.messages) resolve(data as Sent);
        else reject(new Error(data.error || 'send_failed'));
      };
      xhr.onerror = () => reject(new Error('network'));
      xhr.send(form);
    }));
  }
  // Grande: directo al storage, privado (lib/files/direct-upload-client.ts); el servidor de WhatsApp lo baja con una URL firmada que vence.
  const { directUpload } = await import('@/lib/files/direct-upload-client');
  let url: string;
  try {
    url = (await directUpload(f.file, { purpose: 'inbox-media', name: f.name, onProgress })).url;
  } catch {
    throw new Error('file_too_large');
  }
  // Por la cola del chat (./pending.ts): un archivo o una nota de voz no se adelanta a un texto que todavía está saliendo.
  const res = await inboxQueue(threadId)(() =>
    fetch(`/api/inbox/threads/${threadId}/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, mimetype: f.file.type, filename: f.name, size: f.file.size, caption: f.caption, ...(f.caption && f.mentions?.length ? { mentions: f.mentions } : {}), kind: f.kind, duration: f.duration, replyTo: f.replyTo, clientId: f.clientId }),
      signal: withTimeout(undefined, MEDIA_SEND_TIMEOUT_MS),
    }).catch(() => null),
  );
  const data = ((await res?.json().catch(() => ({}))) ?? {}) as Partial<Sent> & { error?: string };
  if (!res?.ok || !data.messages) throw new Error(data.error || 'send_failed');
  return data as Sent;
}
