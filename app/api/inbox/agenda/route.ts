import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { agendaFor, agendaWindow } from '@/lib/inbox/agenda';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * La agenda de la persona para un día (lib/inbox/agenda.ts): ?from=&to= es su
 * día local, hasta 36 h. Los calendarios que conectó en Cal y las reservas de
 * Cal que atiende; nadie más ve la suya.
 */
export async function GET(req: Request) {
  const limited = await limitByIp(req, 'inbox-agenda', 120, 60).catch(() => null);
  if (limited) return limited;
  const params = new URL(req.url).searchParams;
  return withOwnerWs(async (owner, { ws }) => {
    const window = agendaWindow(params.get('from'), params.get('to'));
    if (!window) throw new InboxError('invalid_input', 400);
    return iJson(await agendaFor(ws, owner, window));
  });
}
