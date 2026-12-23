import { NextResponse } from 'next/server';
import { groupsError, groupsSession, readJson } from '@/lib/groups-http';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { exportDelete, exportPatch, exportSendNow, exportsGet, exportsPost } from '@/lib/chat-exports-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Exportaciones programadas de Lines (lib/chat-exports.ts): un CSV de chats, tickets o tareas por mail cada día,
 * semana o mes. Como la descarga (/api/groups/export), solo admins del workspace. Nunca desde un token delegado (MCP):
 * cada mail saca datos de clientes de la app.
 */
const delegated = () => (delegatedIdentity() ? groupsError(401, 'unauthorized') : null);

function idOf(b: Record<string, unknown>): string {
  return typeof b.id === 'string' ? b.id.slice(0, 100) : '';
}

/** { exports, people }: las exportaciones del workspace y a qué admins se pueden mandar. */
export async function GET() {
  const d = delegated();
  if (d) return d;
  const s = await groupsSession({ admin: true });
  if (s instanceof NextResponse) return s;
  return exportsGet('lines', s.ws);
}

/** { kind, freq, time, weekday?, dayOfMonth?, timezone, recipients }: una nueva. { id, action: 'send' }: la manda ahora. */
export async function POST(req: Request) {
  const d = delegated();
  if (d) return d;
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  if (b.action === 'send') return exportSendNow('lines', s.ws, idOf(b));
  return exportsPost('lines', s.ws, s.me, b);
}

/** { id, kind, freq, time, weekday?, dayOfMonth?, timezone, recipients }: la cambia (y recalcula la próxima). */
export async function PATCH(req: Request) {
  const d = delegated();
  if (d) return d;
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  return exportPatch('lines', s.ws, idOf(b), b);
}

/** ?id=: la borra. */
export async function DELETE(req: Request) {
  const d = delegated();
  if (d) return d;
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  return exportDelete('lines', s.ws, (new URL(req.url).searchParams.get('id') ?? '').slice(0, 100));
}
