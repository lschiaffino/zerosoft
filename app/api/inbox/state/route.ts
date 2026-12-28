import { accountDto, inboxCounts, listAccounts, listFolders, listSnippets, sharedSnippetsVersion } from '@/lib/inbox/core';
import { gmailAvailable } from '@/lib/inbox/gmail';
import { outlookAvailable } from '@/lib/inbox/outlook';
import { withOwnerWs } from '@/lib/inbox/http';
import { internalVersion, loadInternalSet } from '@/lib/internal-contacts';
import { ownerRev, versionTag, versioned } from '@/lib/inbox/revisions';
import { whatsappAvailable } from '@/lib/inbox/whatsapp';
import { speedTimer } from '@/lib/speed/collector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Lo que necesita la barra: cuentas, carpetas, contadores y snippets. Con If-None-Match y sin cambios responde 304. */
export async function GET(req: Request) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('inbox.state');
  return (async () => {
    return withOwnerWs(async (owner, { ws }) => {
      // "Por responder" sin lo interno del workspace (lib/internal-contacts.ts); un cambio ahí cambia la versión.
      // Los snippets que comparte el resto del equipo tampoco tocan la revisión de quien mira: van en la versión.
      const iv = await internalVersion(ws, { inboxOwner: owner });
      const sv = await sharedSnippetsVersion(owner, ws);
      return versioned(req, versionTag('s', await ownerRev(owner), `${sv}|${iv}`), async () => {
        const [accounts, folders, counts, snippets] = await Promise.all([listAccounts(owner), listFolders(owner), inboxCounts(owner, new Date(), await loadInternalSet(ws, { inboxOwner: owner })), listSnippets(owner, ws)]);
        return {
          accounts: accounts.map(accountDto),
          folders,
          counts,
          snippets,
          available: { whatsapp: whatsappAvailable(), gmail: gmailAvailable(), outlook: outlookAvailable() },
        };
      });
    });
  })().finally(speed);
}
