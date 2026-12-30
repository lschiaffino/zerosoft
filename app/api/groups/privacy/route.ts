import { NextResponse } from 'next/server';
import { providerFor } from '@/lib/groups';
import { auditLinesAdmin, groupsError, groupsSession, handleGroupsError, numberGuard, readJson } from '@/lib/groups-http';
import { WaPrivacyError, readPrivacy, savePrivacy } from '@/lib/wa-privacy-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function numberParam(req: Request): string {
  return (new URL(req.url).searchParams.get('number') ?? '').slice(0, 100);
}

function fail(err: unknown): NextResponse {
  if (err instanceof WaPrivacyError) return groupsError(err.status, err.code);
  return handleGroupsError(err);
}

/**
 * La privacidad de WhatsApp de una línea, como Ajustes › Privacidad: última vez y en línea, foto de perfil, info,
 * grupos y confirmaciones de lectura. Quien administra la línea.
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  if (row.status !== 'connected') return groupsError(409, 'not_connected');
  try {
    return NextResponse.json(await readPrivacy(providerFor(row)));
  } catch (err) {
    return fail(err);
  }
}

/** Cambia uno o más campos de la privacidad en WhatsApp (`{ last: 'contacts' }`, `{ readreceipts: 'none' }`...). */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  if (row.status !== 'connected') return groupsError(409, 'not_connected');
  const body = await readJson(req);
  try {
    const out = await savePrivacy(providerFor(row), body, { app: 'lines', id: row.id });
    // Un admin de Lines cambiando la privacidad de una línea ajena queda en el registro.
    if (row.owner_id !== s.me) await auditLinesAdmin(s, 'number.privacy', { id: row.id, fields: Object.keys(body).slice(0, 6) });
    return NextResponse.json(out);
  } catch (err) {
    return fail(err);
  }
}
