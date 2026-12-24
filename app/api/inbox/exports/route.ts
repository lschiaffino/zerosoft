import type { NextResponse } from 'next/server';
import { withOwner } from '@/lib/inbox/http';
import { limitWrites } from '@/lib/write-limit';
import { exportDelete, exportPatch, exportSendNow, exportsGet, exportsPost } from '@/lib/chat-exports-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Exportaciones programadas de Inbox (lib/chat-exports.ts): los chats o los mensajes del período de la persona, en un
 * CSV que le llega a ella por mail cada día, semana o mes. withOwner deja afuera los tokens delegados (MCP).
 */

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
}

const idOf = (b: Record<string, unknown>) => (typeof b.id === 'string' ? b.id.slice(0, 100) : '');

/** Con el límite de escrituras de Inbox: "mandar ahora" manda un mail. */
async function writing(owner: string, fn: () => Promise<NextResponse>): Promise<NextResponse> {
  return (await limitWrites('inbox', owner)) ?? fn();
}

/** { exports }: las de la persona. */
export async function GET() {
  return withOwner((owner) => exportsGet('inbox', owner));
}

/** { kind, freq, time, weekday?, dayOfMonth?, timezone }: una nueva. { id, action: 'send' }: la manda ahora. */
export async function POST(req: Request) {
  return withOwner(async (owner) => {
    const b = await readBody(req);
    return writing(owner, () => (b.action === 'send' ? exportSendNow('inbox', owner, idOf(b)) : exportsPost('inbox', owner, owner, b)));
  });
}

/** { id, kind, freq, time, weekday?, dayOfMonth?, timezone }: la cambia. */
export async function PATCH(req: Request) {
  return withOwner(async (owner) => {
    const b = await readBody(req);
    return writing(owner, () => exportPatch('inbox', owner, idOf(b), b));
  });
}

/** ?id=: la borra. */
export async function DELETE(req: Request) {
  return withOwner((owner) => writing(owner, () => exportDelete('inbox', owner, (new URL(req.url).searchParams.get('id') ?? '').slice(0, 100))));
}
