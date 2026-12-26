import { NextRequest, NextResponse } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { forbidden, unauthorized } from '@/lib/crm-http';
import { requestLocale } from '@/lib/request-locale';
import { auditDateParam, crmAuditToCsv, listCrmAudit, nextCursor } from '@/lib/crm-audit';
import { auditCategoryLabel, describeAudit } from '@/lib/crm-audit-describe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Registro de auditoría del CRM (solo admins), lib/crm-audit.ts. Filtros:
 * `from` y `to` (YYYY-MM-DD o ISO), `actor` (id de la persona), `action` (una
 * categoría: export, import, delete, settings, o una acción exacta); `before`
 * pagina. `format=csv` baja lo filtrado (hasta 5.000 eventos), con la
 * descripción en el idioma de quien exporta.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const sp = req.nextUrl.searchParams;
  const csv = sp.get('format') === 'csv';
  const limit = csv ? 5000 : Math.min(Math.max(Number(sp.get('limit')) || 50, 1), 200);
  const rows = await listCrmAudit(user.id, {
    from: auditDateParam(sp.get('from')),
    to: auditDateParam(sp.get('to'), true),
    actorId: sp.get('actor') || null,
    action: sp.get('action') || null,
    before: csv ? null : sp.get('before') || null,
    limit,
  });
  if (csv) {
    const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
    const t = await getTranslations({ locale, namespace: 'crm.audit' });
    const tr = (key: string, values?: Record<string, string | number>) => t(key as never, values as never);
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(crmAuditToCsv(rows, (r) => describeAudit(tr, r), (r) => auditCategoryLabel(tr, r)), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="crm-audit-log-${day}.csv"`,
        'cache-control': 'no-store',
      },
    });
  }
  return NextResponse.json({ rows, next: nextCursor(rows, limit) });
}
