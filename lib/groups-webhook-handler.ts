/**
 * Webhook de los proveedores de Lines. Lo usan las dos rutas: la nueva
 * (/api/groups/webhook/{id}, secreto en el header) y la vieja
 * (/api/groups/webhook/{id}/{secreto}), que sigue para la Cloud API de Meta
 * (no deja mandar headers propios) y para las instancias registradas antes
 * (lib/wa-webhook-secret.ts). Server-only.
 */
import { NextResponse } from 'next/server';
import { getNumberRowById, ingestEvents, providerFor, readConfig, type NumberRow } from './groups';
import { safeEqual } from './groups-provider';
import { limitWebhookByIp } from './rate-limit';
import { readTextCapped } from './safe-fetch';
import { withinBudget } from './webhook-budget';
import { gatedWebhook } from './webhook-gate';

// Las tandas del historial (al vincular) pasan de 2 MB: con ese tope el gateway recibía 413 y, tras sus reintentos,
// las descartaba. 4 MB entra en el límite del cuerpo de una función.
const MAX_BODY = 4 * 1024 * 1024;

async function numberFor(id: string, secret: string): Promise<NumberRow | null> {
  if (!secret) return null;
  const row = await getNumberRowById(id);
  // Mismo 404 para número inexistente y secreto equivocado (no se puede enumerar).
  if (!row || !safeEqual(secret, row.webhook_secret)) return null;
  return row;
}

/** Verificación de Meta: GET con hub.mode=subscribe y el verify token del número. */
export async function handleGroupsWebhookVerify(req: Request, id: string, secret: string): Promise<NextResponse> {
  const row = await numberFor(id, secret);
  if (!row || row.provider !== 'cloud') return new NextResponse('not found', { status: 404 });
  const url = new URL(req.url);
  const token = url.searchParams.get('hub.verify_token') ?? '';
  const expected = readConfig(row).verifyToken ?? '';
  if (url.searchParams.get('hub.mode') !== 'subscribe' || !safeEqual(token, expected)) {
    return new NextResponse('forbidden', { status: 403 });
  }
  return new NextResponse(url.searchParams.get('hub.challenge') ?? '', { status: 200, headers: { 'content-type': 'text/plain' } });
}

/**
 * Eventos del proveedor. Valida el secreto y la firma del proveedor (Meta:
 * X-Hub-Signature-256; WAHA: X-Webhook-Hmac si está), y guarda los mensajes
 * sin duplicar (índice único por id del proveedor). Responde 200 aunque falle
 * un evento que no es un mensaje (un estado, una presencia); si lo que falló es
 * guardar un mensaje, 500 para que el proveedor lo reintente (lo ya guardado no
 * se duplica).
 */
export async function handleGroupsWebhook(req: Request, id: string, secret: string): Promise<NextResponse> {
  // El límite por IP va en memoria (lib/rate-limit.ts: una fila de la base por webhook era de lo que más escribía).
  const limited = limitWebhookByIp(req, 'groups-webhook', 600, 60);
  if (limited) return limited;
  // Tope de webhooks usando la base a la vez (lib/webhook-gate.ts): una ráfaga no deja sin conexiones al resto de la app.
  return gatedWebhook(`lines ${id}`, (keep) => handleGroupsWebhookGated(req, id, secret, keep));
}

async function handleGroupsWebhookGated(req: Request, id: string, secret: string, keep: (work: Promise<unknown>) => void): Promise<NextResponse> {
  const row = await numberFor(id, secret);
  if (!row) return new NextResponse('not found', { status: 404 });
  // Tope antes de leer (content-length) y mientras se lee (un cuerpo sin largo declarado tampoco pasa).
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return new NextResponse('too large', { status: 413 });
  const raw = await readTextCapped(new Response(req.body), MAX_BODY + 1);
  if (Buffer.byteLength(raw) > MAX_BODY) return new NextResponse('too large', { status: 413 });
  let provider;
  try {
    provider = providerFor(row);
  } catch {
    return new NextResponse('unavailable', { status: 503 });
  }
  if (!provider.verifyWebhook({ headers: req.headers, rawBody: raw }, row.webhook_secret)) {
    return new NextResponse('invalid signature', { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse('invalid json', { status: 400 });
  }
  const events = provider.parseWebhook(body);
  // Historial que WhatsApp manda al vincular (Evolution MESSAGES_SET): se guarda sin avisos, reglas ni SLA.
  const history = /^messages[._]set$/i.test(String((body as { event?: unknown } | null)?.event ?? ''));
  // El trabajo con la base, con tope de espera (lib/webhook-budget.ts): si la base anda lenta se contesta 202 y
  // sigue en segundo plano, en vez de cortarse a los 60 s y que el proveedor lo reintente 10 veces.
  const work = (async () => {
    const result = await ingestEvents(row, events, { history });
    // Una línea que recibe en tandas atrasadas (lib/wa-delivery-delay.ts). Solo los gateways de WhatsApp Web: la Cloud
    // API de Meta reintenta por horas y eso no es una línea trabada.
    if (!history && (row.provider === 'managed' || row.provider === 'evolution' || row.provider === 'fake')) {
      const { noteInboundBatch } = await import('./wa-delivery-delay');
      await noteInboundBatch('lines', row, events);
    }
    // Avisos de archivado del teléfono: la prueba de que esa dirección anda (lib/wa-archive-health.ts), una vez por hora.
    if (!history && events.some((e) => e.type === 'archive')) {
      const { noteArchiveEvents } = await import('./wa-archive-health');
      await noteArchiveEvents('lines', row);
    }
    return result;
  })();
  // El lugar del tope se suelta cuando termina el trabajo, aunque se conteste 202 antes.
  keep(work);
  const run = await withinBudget(work, `lines ${row.id}`);
  if (!run.done) return NextResponse.json({ ok: true, queued: true }, { status: 202 });
  const result = run.value;
  // Un mensaje en vivo que no se pudo guardar por algo pasajero (la base, la red): 500 para que el proveedor
  // reintente. Evolution reintenta lo que no es 2xx (hasta 10 veces, de 5 s a 5 min); la Cloud API de Meta reintenta
  // la tanda por más tiempo (horas). Reintentar es seguro: lo ya guardado no se duplica (índice único por id del
  // proveedor), un voto o una reacción repetidos no cambian nada ni vuelven a avisar, y una edición o reacción más
  // vieja no pisa una nueva. El historial y lo que falla por un evento mal formado nunca dan 500.
  if (result.failed) return NextResponse.json({ ok: false, ...result }, { status: 500 });
  return NextResponse.json({ ok: true, ...result });
}
