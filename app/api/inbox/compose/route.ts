import { getThread, listAccounts } from '@/lib/inbox/core';
import { emailProvider } from '@/lib/inbox/email-provider';
import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { limitByIp } from '@/lib/rate-limit';
import { composeSchema } from '@/lib/inbox/schemas';
import { sendToThread } from '@/lib/inbox/send';
import { InboxError } from '@/lib/inbox/types';
import { startWhatsappChat } from '@/lib/inbox/whatsapp';
import { restoreThreads } from '@/lib/inbox/removed';
import { applyAutoReminder } from '@/lib/inbox/auto-remind';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Chat nuevo de WhatsApp (por número) o correo nuevo. Devuelve el chat para abrirlo. */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-compose', 120, 60).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const body = await parseBody(req, composeSchema);
    if (body.channel === 'whatsapp') {
      const t = await startWhatsappChat(owner, body.to, body.accountId);
      // Escribirle a alguien cuyo chat estaba en "Sacados de Inbox" lo vuelve a meter, con su historial.
      if (t.removed_at) await restoreThreads(owner, [t.id]);
      if (body.body?.trim()) await sendToThread(owner, t.id, body.body);
      return iJson({ thread: await getThread(owner, t.id) }, 201);
    }
    const gmail = (await listAccounts(owner)).filter((a) => a.kind === 'gmail' && a.status === 'connected');
    const account = body.accountId ? gmail.find((a) => a.id === body.accountId) : gmail[0];
    if (!account) throw new InboxError('not_connected', 409);
    if (!body.body.trim() && !body.attachments?.length) throw new InboxError('invalid_input', 400);
    const t = await emailProvider(account).compose(account, { to: body.to, cc: body.cc ?? '', bcc: body.bcc ?? '', subject: body.subject, text: body.body, uploads: body.attachments ?? [], ...(typeof body.receipts === 'boolean' ? { receipts: body.receipts } : {}) });
    // Un correo nuevo que pide respuesta deja su recordatorio (lib/inbox/auto-remind.ts); el hilo ya lo trae.
    const autoReminder = await applyAutoReminder(account, t, body.body);
    return iJson({ thread: await getThread(owner, t.id), ...(autoReminder ? { autoReminder } : {}) }, 201);
  });
}
