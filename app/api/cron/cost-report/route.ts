import { NextRequest, NextResponse } from 'next/server';
import { cronAuthError } from '@/lib/status/agent-auth';
import { appSender, sendEmail } from '@/lib/email';
import { getDb } from '@/lib/db';
import { buildReport, fetchCharges, fetchDeploys, renderReport, resolveTeam } from '@/lib/vercel-cost-report';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Informe diario de gasto en Vercel por email (lib/vercel-cost-report.ts). Vercel Cron lo llama dos veces por
 * día (11:30 y 17:30 UTC): la primera manda; la segunda solo si la primera no pudo (por ejemplo, la cuota del día
 * de Resend agotada). Un mail por día: la clave `cost-report:<día>` se toma en send_claims antes de mandar y se
 * suelta si el envío falla; Resend además no repite un envío con la misma Idempotency-Key.
 *
 * Variables: VERCEL_USAGE_TOKEN (token de Vercel del team), COST_REPORT_EMAIL (destinatarios separados por
 * coma), VERCEL_USAGE_TEAM_ID (opcional; por defecto el team por defecto del token). Sin las dos primeras no hace
 * nada. Misma autorización que el resto de los crons (CRON_SECRET como Bearer).
 */
export async function GET(req: NextRequest) {
  const denied = cronAuthError(req);
  if (denied) return denied;
  const token = process.env.VERCEL_USAGE_TOKEN?.trim();
  const to = (process.env.COST_REPORT_EMAIL ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  if (!token || !to.length) return NextResponse.json({ sent: false, reason: 'not_configured' });

  const now = new Date();
  let report;
  try {
    const team = await resolveTeam(token, process.env.VERCEL_USAGE_TEAM_ID?.trim() || undefined);
    const from = new Date(now.getTime() - 10 * 86_400_000);
    const [charges, deploys] = await Promise.all([fetchCharges(token, team, from, now), fetchDeploys(token, team, new Date(now.getTime() - 2 * 86_400_000), now)]);
    report = buildReport(charges, deploys, now);
  } catch (err) {
    console.error('[cost-report] vercel', (err as Error).message);
    return NextResponse.json({ sent: false, reason: 'vercel_error' });
  }
  if (!report) return NextResponse.json({ sent: false, reason: 'no_data' });

  const key = `cost-report:${report.day}`;
  const claimed = await getDb()
    .prepare('INSERT INTO send_claims (key, created_at, done) VALUES (?, ?, 1) ON CONFLICT(key) DO NOTHING')
    .run(key, now.getTime())
    .then((r) => r.changes > 0)
    .catch(() => true);
  if (!claimed) return NextResponse.json({ sent: false, reason: 'already_sent', day: report.day });

  const mail = renderReport(report);
  let res = { ok: true } as Awaited<ReturnType<typeof sendEmail>>;
  for (const address of to) {
    const one = await sendEmail({ to: address, from: appSender(), ...mail, idempotencyKey: `${key.replace(':', '-')}-${address}` });
    if (!one.ok) res = one;
  }
  if (!res.ok) {
    // Que la corrida de la tarde lo pueda intentar otra vez.
    await getDb().prepare('DELETE FROM send_claims WHERE key = ?').run(key).catch(() => undefined);
    console.error('[cost-report] email', res.code ?? res.error);
    return NextResponse.json({ sent: false, reason: res.code ?? 'email_error', day: report.day });
  }
  return NextResponse.json({ sent: true, day: report.day, total: Number(report.total.toFixed(2)) });
}
