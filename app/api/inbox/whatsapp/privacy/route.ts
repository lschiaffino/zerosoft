import { iJson, withOwner } from '@/lib/inbox/http';
import { waProviderFor, whatsappAccountFor } from '@/lib/inbox/whatsapp';
import { InboxError } from '@/lib/inbox/types';
import { WaPrivacyError, readPrivacy, savePrivacy } from '@/lib/wa-privacy-settings';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function accountParam(req: Request): string | null {
  return new URL(req.url).searchParams.get('account') || null;
}

function translated(err: unknown): unknown {
  return err instanceof WaPrivacyError ? new InboxError(err.code, err.status) : err;
}

/**
 * La privacidad de WhatsApp de uno de tus números, como Ajustes › Privacidad. Mismo formato que /api/groups/privacy.
 */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account) throw new InboxError('not_found', 404);
    if (account.status !== 'connected') throw new InboxError('not_connected', 409);
    try {
      return iJson(await readPrivacy(waProviderFor(account)));
    } catch (err) {
      throw translated(err);
    }
  });
}

/** Cambia uno o más campos de la privacidad en WhatsApp. */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-wa-privacy', 60, 600).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account) throw new InboxError('not_found', 404);
    if (account.status !== 'connected') throw new InboxError('not_connected', 409);
    const body: unknown = await req.json().catch(() => null);
    try {
      return iJson(await savePrivacy(waProviderFor(account), body, { app: 'inbox', id: account.id }));
    } catch (err) {
      throw translated(err);
    }
  });
}
