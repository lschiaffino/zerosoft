import { NextRequest, NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/lib/session';
import { importErrorFile } from '@/lib/crm-import-history';
import { sessionImportViewer } from '@/lib/crm-import-history-viewer';
import { notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LOCALES = ['en', 'es', 'pt'];

/** Archivo de errores (CSV) de una importación: las filas originales con su motivo. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const id = sp.get('id') ?? '';
  if (!id || id.length > 80) return notFound();
  const localeParam = sp.get('locale') ?? 'en';
  const locale = LOCALES.includes(localeParam) ? localeParam : 'en';
  const t = await getTranslations({ locale, namespace: 'crm.importHistory.file' });
  const file = await importErrorFile(await sessionImportViewer(user), id, {
    row: t('row'),
    status: t('status'),
    error: t('error'),
    notImported: t('notImported'),
    importedWithWarnings: t('importedWithWarnings'),
  });
  if (!file) return notFound();
  return new NextResponse(`${file.csv}\r\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${file.fileName}"`,
      'cache-control': 'no-store',
    },
  });
}
