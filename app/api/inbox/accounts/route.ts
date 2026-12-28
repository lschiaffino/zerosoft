import { accountDto, deleteAccountRow, getAccount, listAccounts, setAccountAutoRemind, setAccountReadReceipts, setAccountSignature } from '@/lib/inbox/core';
import { emailProvider } from '@/lib/inbox/email-provider';
import { iJson, withOwner } from '@/lib/inbox/http';
import { disconnectWhatsapp } from '@/lib/inbox/whatsapp';
import { InboxError } from '@/lib/inbox/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return withOwner(async (owner) => iJson({ accounts: (await listAccounts(owner)).map(accountDto) }));
}

/** Quitar una cuenta (?id=): se desconecta y se borran sus chats, mensajes y programados de Inbox. */
export async function DELETE(req: Request) {
  return withOwner(async (owner) => {
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const account = await getAccount(owner, id);
    if (account.kind === 'whatsapp') await disconnectWhatsapp(account);
    else await emailProvider(account).disconnect(account);
    await deleteAccountRow(owner, id);
    return iJson({ accounts: (await listAccounts(owner)).map(accountDto) });
  });
}

/**
 * Una cuenta de Gmail de la persona: { id, signature } guarda la firma; { id, readReceipts } prende o apaga la
 * confirmación de lectura de lo que se manda (lib/inbox/read-receipts.ts); { id, autoRemindDays } los recordatorios
 * automáticos (lib/inbox/auto-remind.ts); { id, autoDrafts } los borradores automáticos de la IA (lib/inbox/auto-drafts.ts);
 * { id, away: { on, text, from, until } } la respuesta automática de ausencia (lib/inbox/away.ts).
 */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; signature?: unknown; readReceipts?: unknown; autoRemindDays?: unknown; autoDrafts?: unknown; away?: unknown } | null;
  return withOwner(async (owner) => {
    const id = typeof body?.id === 'string' ? body.id : '';
    const remind = body?.autoRemindDays !== undefined;
    if (remind) await setAccountAutoRemind(owner, id, body?.autoRemindDays);
    const drafts = typeof body?.autoDrafts === 'boolean';
    if (drafts) {
      const { setAccountAutoDrafts } = await import('@/lib/inbox/auto-drafts');
      if (!(await setAccountAutoDrafts(owner, id, body.autoDrafts as boolean))) throw new InboxError('invalid_account', 400);
    }
    const away = body?.away !== undefined;
    if (away) {
      const { setAccountAway } = await import('@/lib/inbox/away');
      await setAccountAway(owner, id, body?.away);
    }
    if (typeof body?.readReceipts === 'boolean') await setAccountReadReceipts(owner, id, body.readReceipts);
    if (body?.signature !== undefined || (typeof body?.readReceipts !== 'boolean' && !remind && !drafts && !away)) await setAccountSignature(owner, id, body?.signature);
    return iJson({ accounts: (await listAccounts(owner)).map(accountDto) });
  });
}
