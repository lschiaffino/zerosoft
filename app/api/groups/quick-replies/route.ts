import { NextResponse } from 'next/server';
import { createQuickReply, deleteQuickReply, listQuickReplies, setQuickReplyMedia, updateQuickReply } from '@/lib/groups';
import { groupsError, groupsSession, handleGroupsError, readJson, str } from '@/lib/groups-http';
import { checkSavedMediaLength, savedMediaFile, SavedMediaError } from '@/lib/saved-reply-media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Respuestas rápidas: se insertan escribiendo /atajo en el editor. */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return NextResponse.json({ quickReplies: await listQuickReplies(s.ws) });
}

/**
 * Crear, o editar con { id }. JSON { id?, shortcut, body }, o multipart con esos campos y además `file` (la foto, el
 * video o el documento que sale con el texto, hasta 4 MB) o `removeMedia=1` para sacarlo. Con archivo el texto puede
 * quedar vacío.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const multipart = (req.headers.get('content-type') ?? '').includes('multipart/form-data');
  try {
    if (!multipart) {
      const b = await readJson(req);
      const input = { shortcut: str(b.shortcut, 30), body: str(b.body, 4000) };
      const id = str(b.id, 100);
      return id
        ? NextResponse.json(await updateQuickReply(s.ws, id, input))
        : NextResponse.json(await createQuickReply(s.ws, input), { status: 201 });
    }
    checkSavedMediaLength(req);
    const form = await req.formData().catch(() => null);
    if (!form) return groupsError(400, 'invalid_input');
    const field = (k: string, max: number) => (typeof form.get(k) === 'string' ? String(form.get(k)).slice(0, max) : undefined);
    const input = { shortcut: field('shortcut', 30), body: field('body', 4000) };
    const id = field('id', 100);
    const file = savedMediaFile(form.get('file'));
    const removeMedia = field('removeMedia', 1) === '1';
    if (!id) {
      const created = await createQuickReply(s.ws, input, !!file);
      if (!file) return NextResponse.json(created, { status: 201 });
      try {
        return NextResponse.json(await setQuickReplyMedia(s.ws, created.id, file), { status: 201 });
      } catch (err) {
        // Sin el archivo la respuesta no es la que se pidió: no queda a medias.
        await deleteQuickReply(s.ws, created.id);
        throw err;
      }
    }
    // El texto primero (con archivo puede quedar vacío), después el archivo.
    const updated = await updateQuickReply(s.ws, id, input, file ? 'set' : removeMedia ? 'remove' : 'keep');
    if (file || (removeMedia && updated.media)) return NextResponse.json(await setQuickReplyMedia(s.ws, id, file));
    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof SavedMediaError) return groupsError(err.status, err.code);
    return handleGroupsError(err);
  }
}

/** ?id=<id> */
export async function DELETE(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  return (await deleteQuickReply(s.ws, id)) ? NextResponse.json({ ok: true }) : groupsError(404, 'not_found');
}
