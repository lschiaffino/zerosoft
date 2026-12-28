import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { trackError, unauthorized } from '@/lib/track-http';
import { buildZip } from '@/lib/zip-writer';
import { ZENDESK_APP_FILES, zendeskAppFiles } from '@/lib/track-zendesk-app';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROOT = path.join(process.cwd(), 'extensions', 'zendesk', 'assets');

/**
 * Descarga la app privada del sidebar de Zendesk (zip para "Upload private
 * app"). Solo admins: es lo que se instala en la cuenta de Zendesk. No lleva
 * ninguna key: se pega al instalarla.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return trackError(403, 'forbidden');
  // Como la URL del webhook de Sentry: el origen por el que el admin abrió Ajustes.
  const origin = new URL(req.url).origin;
  const assets: Record<string, Uint8Array> = {};
  try {
    for (const name of ZENDESK_APP_FILES) assets[name] = await readFile(path.join(ROOT, name));
  } catch {
    return trackError(404, 'not_available');
  }
  const zip = buildZip(zendeskAppFiles(origin, assets));
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': 'attachment; filename="zerosoft-track-zendesk.zip"',
      'content-length': String(zip.length),
      'cache-control': 'private, no-store',
    },
  });
}
