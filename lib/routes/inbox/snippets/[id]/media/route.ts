import type { NextResponse } from 'next/server';
import { usableSnippetMedia } from '@/lib/inbox/core';
import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { ownedFileResponse } from '@/lib/files/serve';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * El archivo de un snippet (foto, video o documento): el composer lo baja al usarlo y lo pone en los adjuntos. Lo baja
 * quien lo creó y, si está compartido, el equipo de ese workspace. Se pone y se saca al guardar el snippet (multipart).
 */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    const media = await usableSnippetMedia(owner, id, ws);
    const res = media ? await ownedFileResponse(req, media.url, { userId: media.owner }) : null;
    return (res as NextResponse | null) ?? iJson({ error: 'not_found' }, 404);
  });
}
