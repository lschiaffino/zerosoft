import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { busyFor, busyWindow } from '@/lib/inbox/agenda';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lo ocupado de la persona para "Compartir disponibilidad" (el campo de Lines
 * y de Inbox, lib/availability.ts): ?from=&to=, hasta 9 días. Solo horarios,
 * sin títulos ni invitados; nadie más ve los suyos.
 */
export async function GET(req: Request) {
  const limited = await limitByIp(req, 'inbox-availability', 60, 60).catch(() => null);
  if (limited) return limited;
  const params = new URL(req.url).searchParams;
  return withOwnerWs(async (owner) => {
    const window = busyWindow(params.get('from'), params.get('to'));
    if (!window) throw new InboxError('invalid_input', 400);
    return iJson(await busyFor(owner, window));
  });
}
