import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { crmError, limitAction, notFound, unauthorized } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';
import { AppCardNotFound, fetchAppCard } from '@/lib/crm-app-cards';
import { isCustomCardId, isRecordLayoutEntity } from '@/lib/crm-record-layout-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?entity=contacts|companies|deals|leads|obj:<id>&id=<registro>&card=<card_…>
 * → el contenido de una tarjeta de app de la ficha, que sirve la app del
 * workspace (lib/crm-app-cards.ts): `{ ok: true, content }` o
 * `{ ok: false, error, status? }` si la app no contestó bien. 404 si la
 * tarjeta no está en la vista de quien pregunta o no ve el registro.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const entity = sp.get('entity');
  const id = sp.get('id') ?? '';
  const card = sp.get('card');
  if (!isRecordLayoutEntity(entity) || !isCustomCardId(card) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return crmError(400, 'invalid_input');
  // Cada apertura de ficha sale a internet: un tope por persona para que no sirva de proxy.
  const limited = await limitAction(user.actingUser?.id ?? user.id, 'app-card', 120, 60);
  if (limited) return limited;
  try {
    const result = await fetchAppCard(user, await sessionScope(user), entity, id, card);
    if (result.kind === 'ok') return NextResponse.json({ ok: true, content: result.content });
    return NextResponse.json({ ok: false, error: result.code, ...(result.status ? { status: result.status } : {}) });
  } catch (err) {
    if (err instanceof AppCardNotFound) return notFound();
    throw err;
  }
}
