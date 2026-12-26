import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { appCardSecret } from '@/lib/crm-app-cards';
import { isCustomCardId } from '@/lib/crm-record-layout-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Secreto con el que se firman los pedidos de una tarjeta de app (owner/admin).
 * GET ?card=<card_…> lo devuelve (y lo crea la primera vez); POST { card } lo
 * cambia por uno nuevo: el anterior deja de valer en el acto.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const card = req.nextUrl.searchParams.get('card');
  if (!isCustomCardId(card)) return crmError(400, 'invalid_input');
  return NextResponse.json({ card, secret: await appCardSecret(user.id, card) }, { headers: { 'cache-control': 'no-store' } });
}

const rotateSchema = z.object({ card: z.string().min(1).max(40) });

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = rotateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!isCustomCardId(parsed.data.card)) return crmError(400, 'invalid_input');
  const secret = await appCardSecret(user.id, parsed.data.card, { rotate: true });
  return NextResponse.json({ card: parsed.data.card, secret }, { headers: { 'cache-control': 'no-store' } });
}
