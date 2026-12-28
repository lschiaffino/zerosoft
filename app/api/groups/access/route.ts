import { NextResponse } from 'next/server';
import { LINES_AI_ACCESS, getPlatformSettings, listLabelAccess, setLabelAccess, updatePlatformSettings, type LinesAiAccess } from '@/lib/groups-access';
import { groupsError, groupsSession, readJson, str, strArr } from '@/lib/groups-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Acceso por etiqueta y teléfonos ocultos: ajustes y quién tiene cada etiqueta. Solo admins. */
export async function GET() {
  const s = await groupsSession({ admin: true });
  if (s instanceof NextResponse) return s;
  return NextResponse.json({ settings: await getPlatformSettings(s.ws), access: await listLabelAccess(s.ws) });
}

/** { labelAccess?, maskRoles?, ai? } (ai: quién usa la IA sobre los chats: everyone, admins u off). */
export async function PATCH(req: Request) {
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  const patch: Record<string, unknown> = {};
  if (typeof b.labelAccess === 'boolean') patch.labelAccess = b.labelAccess;
  if (Array.isArray(b.maskRoles)) patch.maskRoles = strArr(b.maskRoles, 5);
  if (b.ai !== undefined) {
    if (!(LINES_AI_ACCESS as readonly unknown[]).includes(b.ai)) return groupsError(400, 'invalid_input');
    patch.ai = b.ai as LinesAiAccess;
  }
  return NextResponse.json({ settings: await updatePlatformSettings(s.ws, patch) });
}

/** { labelId, personIds }: quién ve los chats con esa etiqueta. */
export async function PUT(req: Request) {
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  const labelId = str(b.labelId, 100);
  if (!labelId) return groupsError(400, 'invalid_label');
  return NextResponse.json({ labelId, personIds: await setLabelAccess(s.ws, labelId, strArr(b.personIds, 200)) });
}
