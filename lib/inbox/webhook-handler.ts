/**
 * Webhook de WhatsApp de una cuenta personal de Inbox. Lo usan las dos rutas:
 * la nueva (/api/inbox/webhook/{id}, secreto en el header) y la vieja
 * (/api/inbox/webhook/{id}/{secreto}), que se acepta mientras haya instancias
 * registradas con ella (lib/wa-webhook-secret.ts). Server-only.
 */
import { NextResponse } from 'next/server';
import { getAccountById } from './core';
import { ingestHistoryChats, ingestWhatsappEvents, scheduleWhatsappBackfill, waProviderFor } from './whatsapp';
import { safeEqual } from '../groups-provider';
import { limitWebhookByIp } from '../rate-limit';
import { readTextCapped } from '../safe-fetch';
import { withinBudget } from '../webhook-budget';
import { gatedWebhook } from '../webhook-gate';

// Las tandas del historial (al vincular) pasan de 2 MB: con ese tope el gateway recibía 413 y, tras sus reintentos,
// las descartaba. 4 MB entra en el límite del cuerpo de una función.
const MAX_BODY = 4 * 1024 * 1024;

/**
 * Valida el secreto (mismo 404 si la cuenta no existe, falta el secreto o no
 * coincide) y que el cuerpo venga de la instancia de esa cuenta.
 */
export async function handleInboxWebhook(req: Request, id: string, secret: string): Promise<NextResponse> {
  // El límite por IP va en memoria (lib/rate-limit.ts: una fila de la base por webhook era de lo que más escribía).
  const limited = limitWebhookByIp(req, 'inbox-webhook', 600, 60);
  if (limited) return limited;
  // Tope de webhooks usando la base a la vez (lib/webhook-gate.ts): una ráfaga no deja sin conexiones al resto de la app.
  return gatedWebhook(`inbox ${id}`, (keep) => handleInboxWebhookGated(req, id, secret, keep));
}

async function handleInboxWebhookGated(req: Request, id: string, secret: string, keep: (work: Promise<unknown>) => void): Promise<NextResponse> {
  const account = await getAccountById(id);
  if (!secret || !account || account.kind !== 'whatsapp' || !account.webhook_secret || !safeEqual(secret, account.webhook_secret)) {
    return new NextResponse('not found', { status: 404 });
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return new NextResponse('too large', { status: 413 });
  const raw = await readTextCapped(new Response(req.body), MAX_BODY + 1);
  if (Buffer.byteLength(raw) > MAX_BODY) return new NextResponse('too large', { status: 413 });
  let provider;
  try {
    provider = waProviderFor(account);
  } catch {
    return new NextResponse('unavailable', { status: 503 });
  }
  if (!provider.verifyWebhook({ headers: req.headers, rawBody: raw }, account.webhook_secret)) {
    return new NextResponse('invalid signature', { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse('invalid json', { status: 400 });
  }
  // Evolution manda el evento como "messages.set" o "MESSAGES_SET" según la versión.
  const event = String((body as { event?: unknown } | null)?.event ?? '').toLowerCase().replace(/_/g, '.');
  // Historial que WhatsApp manda al vincular (MESSAGES_SET): sin avisos ni no leídos.
  const history = event === 'messages.set';
  // El trabajo con la base, con tope de espera (lib/webhook-budget.ts): si la base anda lenta se contesta 202 y
  // sigue en segundo plano, en vez de cortarse a los 60 s y que WhatsApp lo reintente 10 veces.
  const work = (async () => {
    // CHATS_SET: los chats del historial entran a la lista aunque no tengan mensajes todavía.
    const chats = event === 'chats.set' ? await ingestHistoryChats(account, (body as { data?: unknown }).data) : 0;
    const events = provider.parseWebhook(body);
    const result = await ingestWhatsappEvents(account, events, { history });
    // Una línea que recibe en tandas atrasadas (lib/wa-delivery-delay.ts): se anota solo si algo cambió.
    if (!history) {
      const { noteInboundBatch } = await import('../wa-delivery-delay');
      await noteInboundBatch('inbox', account, events);
      // Avisos de archivado del teléfono: la prueba de que esa dirección anda (lib/wa-archive-health.ts), una vez por hora.
      if (events.some((e) => e.type === 'archive')) {
        const { noteArchiveEvents } = await import('../wa-archive-health');
        await noteArchiveEvents('inbox', account);
      }
    }
    // Llegó una tanda del historial: la importación desde el servidor corre cuando termine de llegar.
    if (history || event === 'chats.set') await scheduleWhatsappBackfill(account.id).catch(() => null);
    return { chats, result };
  })();
  // El lugar del tope se suelta cuando termina el trabajo, aunque se conteste 202 antes.
  keep(work);
  const run = await withinBudget(work, `inbox ${account.id}`);
  if (!run.done) return NextResponse.json({ ok: true, queued: true }, { status: 202 });
  const { chats, result } = run.value;
  // Un mensaje que no se pudo guardar: 500 para que el servidor de WhatsApp lo reintente (lo ya guardado no se duplica).
  if (result.failed) return NextResponse.json({ ok: false, chats, ...result }, { status: 500 });
  return NextResponse.json({ ok: true, chats, ...result });
}
