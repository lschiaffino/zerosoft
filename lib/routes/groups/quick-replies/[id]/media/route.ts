import { NextResponse } from 'next/server';
import { quickReplyMediaUrl } from '@/lib/groups';
import { groupsError, groupsSession } from '@/lib/groups-http';
import { ownedFileResponse } from '@/lib/files/serve';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * El archivo de una respuesta rápida (foto, video o documento): el composer lo baja al usarla y lo pone en la bandeja
 * de adjuntos. Se pone y se saca con POST /api/groups/quick-replies (multipart).
 */
export async function GET(req: Request, ctx: Ctx) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const { id } = await ctx.params;
  const url = await quickReplyMediaUrl(s.ws, id);
  const res = url ? await ownedFileResponse(req, url, { workspaceId: s.ws }) : null;
  return res ?? groupsError(404, 'not_found');
}
