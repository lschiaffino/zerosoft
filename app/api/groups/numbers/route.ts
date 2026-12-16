import { NextResponse } from 'next/server';
import { personalSpaceHiddenFor } from '@/lib/personal-space-data';
import { availableProviders, createNumber, listNumbers } from '@/lib/groups';
import { groupsError, groupsSession, handleGroupsError, readJson, sessionViewer, str } from '@/lib/groups-http';
import { withManage } from '@/lib/groups-number-perms';
import { withNumberStats } from '@/lib/groups-number-stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Líneas que quien pide puede ver (sin credenciales), cuáles administra y los
 * proveedores disponibles. `canEdit`: puede agregar líneas. Con `?stats=1`, cada
 * línea trae su último mensaje y sus chats abiertos (la tabla de Números).
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const viewer = await sessionViewer(s);
  const list = withManage(s.manager, await listNumbers(s.ws, viewer));
  const numbers = new URL(req.url).searchParams.get('stats') === '1' ? await withNumberStats(s.ws, viewer, list) : list;
  return NextResponse.json({ numbers, providers: availableProviders(), canEdit: s.manager.canAdd, isAdmin: s.isAdmin });
}

/**
 * Agrega una línea: admins, o members con permiso para conectar números. Queda
 * a nombre de quien la agrega, admins incluidos; la que agrega un member además
 * nace privada (ver lib/groups-number-perms.ts). La de un admin conserva la
 * visibilidad de siempre (abierta a todo el workspace). Las credenciales se
 * guardan cifradas.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  if (!s.manager.canAdd) return groupsError(403, 'forbidden');
  // Espacio personal oculto (lib/personal-space.ts): quien es parte de un workspace conecta sus líneas ahí,
  // no en su espacio propio (pasa si quedó en él porque el workspace le pide dos pasos o SSO).
  if (!s.user.actingUser && (await personalSpaceHiddenFor(s.user.id))) return groupsError(409, 'personal_space_hidden');
  const body = await readJson(req);
  try {
    const config = body.config && typeof body.config === 'object' ? (body.config as Record<string, unknown>) : {};
    const own = s.isAdmin ? { ownerId: s.me } : { ownerId: s.me, visibility: 'restricted' as const };
    const number = await createNumber(s.ws, s.me, { name: str(body.name, 80), provider: str(body.provider, 20) ?? '', config, ...own });
    // Una línea nueva es de quien la agrega: control completo.
    return NextResponse.json({ ...number, canManage: true, fullControl: true }, { status: 201 });
  } catch (err) {
    return handleGroupsError(err);
  }
}
