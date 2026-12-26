import { NextRequest, NextResponse } from 'next/server';
import { withSocial } from '@/lib/social-http';
import { buildReportEmail } from '@/lib/social-reports';
import { isValidTimeZone } from '@/lib/user-tz';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Cómo se vería hoy el email del reporte para quien mira, con sus cuentas
 * (?frequency=weekly|monthly, ?tz=, ?locale=). No manda nada. El HTML es el
 * del email, con el texto del usuario escapado; además sin scripts (CSP).
 */
export async function GET(req: NextRequest) {
  return withSocial(async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const frequency = sp.get('frequency') === 'monthly' ? 'monthly' : 'weekly';
    const tz = sp.get('tz') ?? 'UTC';
    const mail = await buildReportEmail(actor, { frequency, timezone: isValidTimeZone(tz) ? tz : 'UTC', locale: sp.get('locale'), from: null });
    if (!mail) return NextResponse.json({ error: 'no_accounts' }, { status: 404 });
    return new NextResponse(mail.html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'",
        'x-content-type-options': 'nosniff',
      },
    });
  });
}
