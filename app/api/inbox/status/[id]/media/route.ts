import { getDb } from '@/lib/db';
import { getAccount } from '@/lib/inbox/core';
import { iJson, withOwner } from '@/lib/inbox/http';
import { fetchWhatsappMedia } from '@/lib/inbox/whatsapp';
import { statusMediaRow } from '@/lib/wa-statuses';
import { statusMediaResponse } from '@/lib/wa-statuses-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * La foto o el video de un estado de WhatsApp de una cuenta de la persona: se baja del servidor de WhatsApp en el
 * momento (no se guarda: vence en 24 h) y queda en la caché privada del navegador un rato.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const accounts = (await getDb().prepare("SELECT id FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp'").all(owner)) as Array<{ id: string }>;
    const row = await statusMediaRow('inbox', accounts.map((a) => a.id), id);
    if (!row) return iJson({ error: 'not_found' }, 404);
    const account = await getAccount(owner, row.account_id);
    try {
      return statusMediaResponse(await fetchWhatsappMedia(account, row.media_ref), row.media_type);
    } catch {
      // WhatsApp ya no lo tiene o la cuenta no está conectada: la pantalla muestra que no se pudo cargar.
      return iJson({ error: 'media_unavailable' }, 502);
    }
  });
}
