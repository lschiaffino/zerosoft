import { accountDto } from '@/lib/inbox/core';
import { iJson, withOwner } from '@/lib/inbox/http';
import { connectWhatsapp, disconnectWhatsapp, pairWhatsapp, resyncWhatsapp, whatsappAccountFor, whatsappState } from '@/lib/inbox/whatsapp';
import { InboxError } from '@/lib/inbox/types';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** `?account=`: uno de los números de la persona (puede tener varios). Sin él, el primero. */
function accountParam(req: Request): string | null {
  return new URL(req.url).searchParams.get('account') || null;
}

/** Estado de la vinculación (la pantalla del QR lo pide cada pocos segundos). */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account || !account.provider) return iJson({ account: account ? accountDto(account) : null, state: { status: 'disconnected' } });
    const state = await whatsappState(account);
    return iJson({ account: accountDto(account), state });
  });
}

/**
 * Vincular: crea la instancia y devuelve el QR para escanear con el teléfono.
 * `?resync=1`: vuelve a vincular para que WhatsApp mande el historial.
 * `?add=1`: un número más (hasta MAX_WHATSAPP_ACCOUNTS).
 * `?pair=1` con { phone }: el código para vincular desde el teléfono en vez del QR (después de vincular; con `?account=`).
 */
export async function POST(req: Request) {
  const sp = new URL(req.url).searchParams;
  const pair = sp.get('pair') === '1';
  // Pedir el código no crea instancias: su propio tope, aparte del de vincular.
  const limited = await limitByIp(req, pair ? 'inbox-wa-pair' : 'inbox-wa-connect', 20, 600).catch(() => null);
  if (limited) return limited;
  const accountId = accountParam(req);
  return withOwner(async (owner) => {
    if (pair) {
      const account = await whatsappAccountFor(owner, accountId);
      if (!account) throw new InboxError('not_connected', 409);
      const b = (await req.json().catch(() => ({}))) as { phone?: unknown };
      return iJson(await pairWhatsapp(account, typeof b.phone === 'string' ? b.phone.slice(0, 40) : ''));
    }
    const { account, state } = sp.get('resync') === '1' ? await resyncWhatsapp(owner, accountId) : await connectWhatsapp(owner, { accountId, add: sp.get('add') === '1' });
    return iJson({ account: accountDto(account), state });
  });
}

/** Desvincular (los chats guardados quedan). */
export async function DELETE(req: Request) {
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (account) await disconnectWhatsapp(account);
    return iJson({ ok: true });
  });
}
