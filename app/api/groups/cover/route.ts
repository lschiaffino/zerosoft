import { NextResponse } from 'next/server';
import { copyLineOrganization, lineOrganizations } from '@/lib/groups-cover';
import { groupsError, groupsSession, handleGroupsError, readJson, sessionViewer, str } from '@/lib/groups-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Cubrir una línea: cómo la tiene organizada su dueña (sus listas privadas de esa línea y sus carpetas personales
 * con chats de esa línea), para quien tiene acceso a la línea. { lines: [{ numberId, owner, lists, folders }] }.
 * ?number=<id> trae solo esa. Una línea que no se ve, propia o sin dueña no aparece (lib/groups-cover.ts). Solo lee.
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const number = new URL(req.url).searchParams.get('number')?.slice(0, 100) || undefined;
  return NextResponse.json({ lines: await lineOrganizations(await sessionViewer(s), number) });
}

/**
 * "Mi copia": { number } pasa la organización de la dueña de esa línea a listas y carpetas propias de quien pide,
 * para cambiarlas sin tocar las de ella. { owner, lists, folders, chats } con lo que se creó. 404 si no puede cubrir
 * la línea. Se llama con un clic; lo de la dueña no se escribe nunca.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  try {
    const res = await copyLineOrganization(await sessionViewer(s), str(b.number, 100) ?? '');
    return res ? NextResponse.json(res, { status: 201 }) : groupsError(404, 'not_found');
  } catch (err) {
    return handleGroupsError(err);
  }
}
