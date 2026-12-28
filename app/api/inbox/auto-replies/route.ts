import { getAccount, listAccounts } from '@/lib/inbox/core';
import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { listInboxAutoReplies, setInboxAutoReplies } from '@/lib/inbox/wa-auto-replies';
import type { AutoReplySettings } from '@/lib/wa-auto-reply-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Mensajes automáticos de bienvenida y ausencia de cada número de WhatsApp de la persona (lib/inbox/wa-auto-replies.ts),
 * con la misma forma que los de Lines (app/api/groups/auto-replies) para la misma pantalla.
 */
export async function GET() {
  return withOwnerWs(async (owner) => {
    const accounts = (await listAccounts(owner)).filter((a) => a.kind === 'whatsapp' && (a.status === 'connected' || a.address));
    const settings = await listInboxAutoReplies(
      owner,
      accounts.map((a) => a.id),
    );
    const byId = new Map(settings.map((s) => [s.accountId, s]));
    return iJson({
      lines: accounts.map((a) => {
        const s = byId.get(a.id)!;
        return { id: a.id, name: a.label || 'WhatsApp', phone: a.address, status: a.status, canManage: true, settings: s.settings, active: s.active };
      }),
    });
  });
}

/** { numberId (el id de la cuenta de WhatsApp), greetingOn, greetingText, awayOn, awayText, awayMode, hours, timezone, from, until } */
export async function PUT(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    // cleanAutoReplyInput valida cada campo.
    const body = ((await req.json().catch(() => null)) ?? {}) as Partial<AutoReplySettings> & { numberId: string };
    const id = typeof body.numberId === 'string' ? body.numberId.slice(0, 100) : '';
    if (!id) throw new InboxError('invalid_input', 400);
    const account = await getAccount(owner, id);
    if (account.kind !== 'whatsapp') throw new InboxError('invalid_account', 400);
    const saved = await setInboxAutoReplies(owner, ws, account.id, body);
    if (!saved) throw new InboxError('invalid_input', 400);
    return iJson(saved);
  });
}
