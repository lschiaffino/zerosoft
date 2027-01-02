import { NextResponse } from 'next/server';
import { getNumberRow, listNumbers, providerFor } from '@/lib/groups';
import { groupsError, groupsSession, sessionViewer } from '@/lib/groups-http';
import { MAX_INBOUND_MEDIA } from '@/lib/groups-provider-bridge';
import { readStatusRef, statusMediaRow } from '@/lib/wa-statuses';
import { statusMediaResponse } from '@/lib/wa-statuses-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * La foto o el video de un estado de WhatsApp de una línea que quien pide ve: se baja del servidor de WhatsApp en el
 * momento (no se guarda: vence en 24 h) y queda en la caché privada del navegador un rato.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const viewer = await sessionViewer(s);
  const numbers = await listNumbers(s.ws, viewer);
  const row = await statusMediaRow('lines', numbers.map((n) => n.id), id);
  const ref = row ? readStatusRef(row.media_ref) : null;
  const number = row && ref ? await getNumberRow(s.ws, row.account_id) : null;
  if (!row || !ref || !number) return groupsError(404, 'not_found');
  try {
    const provider = providerFor(number);
    if (!provider.fetchMedia) return groupsError(404, 'not_found');
    return statusMediaResponse(await provider.fetchMedia(ref, MAX_INBOUND_MEDIA), row.media_type);
  } catch {
    // WhatsApp ya no lo tiene o la línea no está conectada: la pantalla muestra que no se pudo cargar.
    return groupsError(502, 'media_unavailable');
  }
}
