import { getDb } from '@/lib/db';
import { getAccount } from '@/lib/inbox/core';
import { iJson, withOwner } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { waProviderFor } from '@/lib/inbox/whatsapp';
import { listStatuses, markStatusesViewed, storeOwnTextStatus } from '@/lib/wa-statuses';
import { statusBg, STATUS_TEXT_MAX } from '@/lib/wa-statuses-core';
import { limitWrites } from '@/lib/write-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WaAccount = { id: string; label: string; address: string; status: string };

/** Las cuentas de WhatsApp de la persona. */
async function waAccounts(owner: string): Promise<WaAccount[]> {
  return (await getDb()
    .prepare("SELECT id, label, address, status FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp' ORDER BY created_at")
    .all(owner)) as WaAccount[];
}

/**
 * Inbox › Estados: los estados de WhatsApp (historias de 24 h) de las cuentas de WhatsApp de la persona
 * (lib/wa-statuses.ts), y las cuentas desde donde puede publicar uno de texto.
 */
export async function GET() {
  return withOwner(async (owner) => {
    const accounts = await waAccounts(owner);
    const list = await listStatuses('inbox', accounts.map((a) => a.id), '');
    return iJson({
      list,
      lines: accounts.filter((a) => a.status === 'connected').map((a) => ({ id: a.id, name: a.label || (a.address ? `+${a.address.replace(/\D/g, '')}` : a.id) })),
    });
  });
}

/**
 * { action: 'seen', ids } marca como vistos esos estados. { action: 'post', accountId, text, bg } publica un estado de
 * texto desde esa cuenta para todos sus contactos (solo Evolution y el WhatsApp falso: si no, 409 unsupported).
 */
export async function POST(req: Request) {
  return withOwner(async (owner) => {
    const limited = await limitWrites('inbox', owner);
    if (limited) return limited;
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const accounts = await waAccounts(owner);
    if (body.action === 'seen') {
      const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string') : [];
      return iJson({ ok: true, changed: await markStatusesViewed('inbox', accounts.map((a) => a.id), ids) });
    }
    if (body.action !== 'post') throw new InboxError('invalid_input', 400);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > STATUS_TEXT_MAX) throw new InboxError('invalid_input', 400);
    const accountId = typeof body.accountId === 'string' ? body.accountId : '';
    if (!accounts.some((a) => a.id === accountId)) throw new InboxError('not_found', 404);
    const account = await getAccount(owner, accountId);
    const provider = waProviderFor(account);
    if (!provider.postTextStatus) return iJson({ error: 'unsupported' }, 409);
    const bg = statusBg(body.bg);
    const { providerMessageId } = await provider.postTextStatus(text, bg);
    await storeOwnTextStatus('inbox', { accountId: account.id, scopeId: owner }, providerMessageId, text, bg);
    return iJson({ ok: true }, 201);
  });
}
