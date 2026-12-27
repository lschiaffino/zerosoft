/**
 * Las respuestas de las rutas de exportaciones programadas, iguales en Lines (/api/groups/exports) e Inbox
 * (/api/inbox/exports). Cada ruta resuelve antes quién pide y de qué es (el workspace o la persona). Server-only.
 */
import { NextResponse } from 'next/server';
import { cleanExportInput, ExportInputError, type ExportApp } from './chat-exports-shared';
import { createExport, deleteExport, linesExportPeople, listExports, sendExportNow, updateExport } from './chat-exports';

const NO_STORE = { 'cache-control': 'private, no-store' };

function fail(err: unknown): NextResponse {
  if (err instanceof ExportInputError) return NextResponse.json({ error: err.code }, { status: err.code === 'too_soon' ? 429 : 400, headers: NO_STORE });
  throw err;
}

/** La lista y, en Lines, a quiénes se puede mandar (admins del workspace con email; sin el email, que no hace falta). */
export async function exportsGet(app: ExportApp, scope: string): Promise<NextResponse> {
  const people = app === 'lines' ? (await linesExportPeople(scope)).map((p) => ({ id: p.id, name: p.name || p.email })) : [];
  return NextResponse.json({ exports: await listExports(app, scope), people }, { headers: NO_STORE });
}

export async function exportsPost(app: ExportApp, scope: string, actor: string, body: unknown): Promise<NextResponse> {
  try {
    return NextResponse.json({ export: await createExport(app, scope, actor, cleanExportInput(app, body)) }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

export async function exportPatch(app: ExportApp, scope: string, id: string, body: unknown): Promise<NextResponse> {
  try {
    const out = await updateExport(app, scope, id, cleanExportInput(app, body));
    return out ? NextResponse.json({ export: out }, { headers: NO_STORE }) : NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

export async function exportDelete(app: ExportApp, scope: string, id: string): Promise<NextResponse> {
  return (await deleteExport(app, scope, id)) ? NextResponse.json({ ok: true }, { headers: NO_STORE }) : NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
}

/** "Mandar ahora". */
export async function exportSendNow(app: ExportApp, scope: string, id: string): Promise<NextResponse> {
  try {
    const out = await sendExportNow(app, scope, id);
    return out ? NextResponse.json({ export: out }, { headers: NO_STORE }) : NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}
