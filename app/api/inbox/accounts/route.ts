import { accountDto, deleteAccountRow, getAccount, listAccounts, setAccountSignature } from '@/lib/inbox/core';
import { disconnectGmail } from '@/lib/inbox/gmail';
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
    else await disconnectGmail(account);
    await deleteAccountRow(owner, id);
    return iJson({ accounts: (await listAccounts(owner)).map(accountDto) });
  });
}

/** { id, signature }: la firma de una cuenta de Gmail de la persona. */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown; signature?: unknown } | null;
  return withOwner(async (owner) => {
    await setAccountSignature(owner, typeof body?.id === 'string' ? body.id : '', body?.signature);
    return iJson({ accounts: (await listAccounts(owner)).map(accountDto) });
  });
}
