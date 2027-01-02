import { isArchiveSource, listArchiveHistory } from '@/lib/archive-events';
import { iJson, withOwner } from '@/lib/inbox/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Historial de archivado de Inbox (lib/archive-events.ts): solo los chats de quien pide, lo más nuevo primero.
 * GET ?source=app|bulk|assistant|snooze|phone|auto|api|mcp&cursor=…&limit=…
 */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const p = new URL(req.url).searchParams;
    const source = p.get('source');
    const page = await listArchiveHistory('inbox', owner, {
      source: isArchiveSource(source) ? source : null,
      cursor: p.get('cursor'),
      limit: Number(p.get('limit')) || 50,
    });
    return iJson(page);
  });
}
