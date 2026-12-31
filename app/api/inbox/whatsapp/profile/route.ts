import { iJson, withOwner } from '@/lib/inbox/http';
import { waProviderFor, whatsappAccountFor } from '@/lib/inbox/whatsapp';
import { InboxError } from '@/lib/inbox/types';
import { WaProfileError, readOwnProfile, saveOwnProfile } from '@/lib/wa-profile';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function accountParam(req: Request): string | null {
  return new URL(req.url).searchParams.get('account') || null;
}

function translated(err: unknown): unknown {
  return err instanceof WaProfileError ? new InboxError(err.code, err.status) : err;
}

/** El perfil de WhatsApp de uno de los números de la persona (foto, nombre e info), como Ajustes › Perfil. */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account || account.status !== 'connected') throw new InboxError('not_connected', 409);
    try {
      return iJson(await readOwnProfile(waProviderFor(account), account.address));
    } catch (err) {
      throw translated(err);
    }
  });
}

/** Cambia el nombre, la info o la foto (base64; null la saca) en WhatsApp. */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-wa-profile', 30, 600).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account || account.status !== 'connected') throw new InboxError('not_connected', 409);
    const body: unknown = await req.json().catch(() => null);
    try {
      return iJson(await saveOwnProfile(waProviderFor(account), account.address, body));
    } catch (err) {
      throw translated(err);
    }
  });
}
