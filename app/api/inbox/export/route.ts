import { NextResponse } from 'next/server';
import { withOwner } from '@/lib/inbox/http';
import { inboxChatsCsv, inboxMessagesCsv } from '@/lib/inbox/export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * CSV del Inbox de la persona: ?type=chats (sus chats de todos los canales) o ?type=messages&days=1|7|30 (los
 * mensajes de los últimos días). Lo mismo que le llega con una exportación programada (lib/chat-exports.ts).
 */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const p = new URL(req.url).searchParams;
    const type = p.get('type') ?? 'chats';
    const now = new Date();
    let csv: string;
    if (type === 'chats') csv = (await inboxChatsCsv(owner)).csv;
    else if (type === 'messages') {
      const days = [1, 7, 30].includes(Number(p.get('days'))) ? Number(p.get('days')) : 7;
      csv = (await inboxMessagesCsv(owner, new Date(now.getTime() - days * 86_400_000), now)).csv;
    } else return NextResponse.json({ error: 'invalid_type' }, { status: 400 });
    return new NextResponse(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="inbox-${type}-${now.toISOString().slice(0, 10)}.csv"`,
        'cache-control': 'private, no-store',
      },
    });
  });
}
