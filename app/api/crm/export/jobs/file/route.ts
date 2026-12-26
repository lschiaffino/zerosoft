import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { crmError, unauthorized } from '@/lib/crm-http';
import { readExportFile } from '@/lib/crm-export-jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** El archivo de un export por mail (`?id=`): solo para quien lo pidió, mientras no venza. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const file = await readExportFile(user, req.nextUrl.searchParams.get('id') ?? '');
  if (!file) return crmError(404, 'not_found');
  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      'content-type': file.mime,
      'content-disposition': `attachment; filename="${file.filename.replace(/["\\\r\n]/g, '')}"`,
      'cache-control': 'private, no-store',
    },
  });
}
