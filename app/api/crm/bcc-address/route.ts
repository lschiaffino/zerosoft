import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { unauthorized } from '@/lib/crm-http';
import { limitWrites } from '@/lib/write-limit';
import { getCrmBccAddress } from '@/lib/crm-bcc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Rota la dirección BCC de quien llama (lib/crm-bcc.ts): la vieja deja de
 * registrar emails. La dirección actual la muestra Ajustes › Integraciones.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const personId = realUserId(user);
  const limited = await limitWrites('crm:bcc-address', personId, 20);
  if (limited) return limited;
  return NextResponse.json(await getCrmBccAddress(user.id, personId, { rotate: true }));
}
