import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import { workspacePeople } from '@/lib/crm-import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Las personas que pueden ser owner de un registro (como /crm/v3/owners de
 * HubSpot): el dueño del workspace y sus miembros, sin invitados. El `id` es
 * el que va en `ownerId`.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const people = await workspacePeople(auth.user.id);
  const email = req.nextUrl.searchParams.get('email')?.trim().toLowerCase();
  const owners = people
    .filter((p) => !email || p.email.toLowerCase() === email)
    .map((p) => ({ id: p.id, email: p.email, name: p.name || null }))
    .sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
  return NextResponse.json({ owners });
}
