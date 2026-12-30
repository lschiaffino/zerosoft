import { NextResponse } from 'next/server';
import { groupsSession, sessionViewer } from '@/lib/groups-http';
import { messagesByKind } from '@/lib/groups-search-kind';
import { isSearchKind } from '@/lib/wa-search-kinds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Buscar por tipo, como los filtros del buscador de WhatsApp: ?kind=photos|videos|links|audio|docs trae eso de todos
 * los chats que quien pide ve (lib/groups-search-kind.ts), lo más nuevo primero. ?q= filtra por el texto, el archivo
 * o el chat; ?before= pagina con la fecha del último de la página anterior.
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const sp = new URL(req.url).searchParams;
  const kind = sp.get('kind');
  if (!isSearchKind(kind)) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  return NextResponse.json(await messagesByKind(await sessionViewer(s), kind, sp.get('q') ?? '', sp.get('before') ?? undefined));
}
