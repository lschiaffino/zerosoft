import { accountDto, deleteAccountRow, getAccount, listAccounts, setAccountAutoRemind, setAccountReadReceipts, setAccountSignature } from '@/lib/inbox/core';
import { emailProvider } from '@/lib/inbox/email-provider';
import { iJson, withOwner } from '@/lib/inbox/http';
import { disconnectWhatsapp } from '@/lib/inbox/whatsapp';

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
 * automáticos (lib/inbox/auto-remind.ts).
 */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; signature?: unknown; readReceipts?: unknown; autoRemindDays?: unknown } | null;
  return withOwner(async (owner) => {
    const id = typeof body?.id === 'string' ? body.id : '';
    const remind = body?.autoRemindDays !== undefined;
    if (remind) await setAccountAutoRemind(owner, id, body?.autoRemindDays);
    if (typeof body?.readReceipts === 'boolean') await setAccountReadReceipts(owner, id, body.readReceipts);
    if (body?.signature !== undefined || (typeof body?.readReceipts !== 'boolean' && !remind)) await setAccountSignature(owner, id, body?.signature);
    return iJson({ accounts: (await listAccounts(owner)).map(accountDto) });
  });
}
