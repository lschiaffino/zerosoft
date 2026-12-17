import { NextResponse } from 'next/server';
import { listNumbers } from '@/lib/groups';
import { groupsError, groupsSession, numberGuard, readJson, sessionViewer, str } from '@/lib/groups-http';
import { canManageNumber } from '@/lib/groups-number-perms';
import { listAutoReplies, setAutoReplies } from '@/lib/groups-auto-replies';
import type { AutoReplySettings } from '@/lib/wa-auto-reply-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Mensajes automáticos de bienvenida y ausencia de cada línea que la persona ve (lib/groups-auto-replies.ts), con si
 * puede cambiarlos (quien administra la línea, lib/groups-number-perms.ts).
 */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const numbers = await listNumbers(s.ws, await sessionViewer(s));
  const settings = await listAutoReplies(
    s.ws,
    numbers.map((n) => n.id),
  );
  const byId = new Map(settings.map((x) => [x.numberId, x]));
  return NextResponse.json({
    lines: numbers.map((n) => ({
      id: n.id,
      name: n.name,
      phone: n.phone,
      color: n.color,
      status: n.status,
      canManage: canManageNumber(s.manager, n),
      ...byId.get(n.id)!,
    })),
  });
}

/** { numberId, greetingOn, greetingText, awayOn, awayText, awayMode, hours, timezone, from, until } */
export async function PUT(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  // El tipo le da al catálogo del MCP el esquema exacto; cleanAutoReplyInput valida cada campo.
  const body = (await readJson(req)) as Partial<AutoReplySettings> & { numberId: string };
  const id = str(body.numberId, 100);
  if (!id) return groupsError(400, 'invalid_input');
  const row = await numberGuard(s, id);
  if (row instanceof NextResponse) return row;
  const saved = await setAutoReplies(s.ws, row.id, s.me, body);
  return saved ? NextResponse.json(saved) : groupsError(400, 'invalid_input');
}
