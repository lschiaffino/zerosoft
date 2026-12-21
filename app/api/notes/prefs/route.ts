import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { noteOwner } from '@/lib/notes';
import { invalidInput, jsonError, limitWrites } from '@/lib/write-limit';
import { z } from 'zod';
import { DefaultNotebookError, getNotePrefs, saveNotePrefs } from '@/lib/notes-prefs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return jsonError(401, 'unauthorized');
  const owner = noteOwner(user);
  // draftScope: de quién es el borrador local del bloc (ver NotesHome); no sale de esta persona.
  return NextResponse.json({ ...(await getNotePrefs(owner)), draftScope: `${user.id}:${owner.personId}` });
}

const schema = z.object({
  home: z.array(z.string().max(30)).max(20).optional(),
  scratch: z.string().max(20_000).optional(),
  defaultNotebookId: z.string().min(1).max(100).nullable().optional(),
});

/** Widgets del inicio, bloc rápido y libreta por defecto. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError(401, 'unauthorized');
  const owner = noteOwner(user);
  const limited = await limitWrites('notes:write', owner.personId);
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    return NextResponse.json(await saveNotePrefs(owner, parsed.data));
  } catch (err) {
    if (err instanceof DefaultNotebookError) return jsonError(404, 'notebook_not_found');
    throw err;
  }
}
