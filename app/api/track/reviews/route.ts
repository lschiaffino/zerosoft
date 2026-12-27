import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { unauthorized } from '@/lib/track-http';
import { rateLimit } from '@/lib/rate-limit';
import { listReviewRequests } from '@/lib/track-pr-review';
import { reviewOwner } from '@/lib/track-pr-review-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * La cola de Reviews de My issues: los PRs abiertos que le piden review a la persona en GitHub (con su cuenta de
 * Fleet), incluidos los que no están vinculados a ningún issue. connected false: no conectó GitHub en Fleet. Los que ya
 * salen como issue en la pestaña no se repiten. error: GitHub no contestó (github_unauthorized, github_rate_limited…).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const { ws, person } = reviewOwner(user);
  // La búsqueda de GitHub deja 30 por minuto por cuenta: con margen para el resto de la revisión.
  const limited = await rateLimit(`track-pr-review-list:${person}`, 20, 60);
  if (!limited.ok) return NextResponse.json({ connected: true, rows: [], error: 'rate_limited' }, { headers: { 'cache-control': 'private, no-store' } });
  const data = await listReviewRequests(user.team?.id ?? null, ws, person);
  return NextResponse.json(data, { headers: { 'cache-control': 'private, no-store' } });
}
