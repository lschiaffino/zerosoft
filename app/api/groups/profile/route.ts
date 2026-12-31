import { NextResponse } from 'next/server';
import { providerFor } from '@/lib/groups';
import { auditLinesAdmin, groupsError, groupsSession, handleGroupsError, numberGuard, readJson } from '@/lib/groups-http';
import { WaProfileError, readOwnProfile, saveOwnProfile } from '@/lib/wa-profile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function numberParam(req: Request): string {
  return (new URL(req.url).searchParams.get('number') ?? '').slice(0, 100);
}

function fail(err: unknown): NextResponse {
  if (err instanceof WaProfileError) return groupsError(err.status, err.code);
  return handleGroupsError(err);
}

/** El perfil de WhatsApp de una línea (foto, nombre e info), como Ajustes › Perfil. Quien administra la línea. */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  try {
    return NextResponse.json(await readOwnProfile(providerFor(row), row.phone));
  } catch (err) {
    return fail(err);
  }
}

/** Cambia el nombre, la info o la foto (base64; null la saca) del WhatsApp de la línea. */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  const body = await readJson(req);
  try {
    const out = await saveOwnProfile(providerFor(row), row.phone, body);
    // Un admin de Lines cambiando el perfil de una línea ajena queda en el registro.
    if (!s.isAdmin && row.owner_id !== s.me) await auditLinesAdmin(s, 'number.profile', { id: row.id, fields: Object.keys(body).slice(0, 5) });
    return NextResponse.json(out);
  } catch (err) {
    return fail(err);
  }
}
