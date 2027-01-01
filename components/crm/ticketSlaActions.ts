'use server';

import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { saveTicketSlaPolicy, type SlaPolicy } from '@/lib/crm-ticket-sla';

/** Ajustes › Ventas › SLAs de tickets: solo admins guardan la política del workspace. */
export async function saveTicketSlasAction(policy: unknown): Promise<{ ok: true; policy: SlaPolicy } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: 'unauthorized' };
  if (!isWorkspaceAdmin(user)) return { ok: false, error: 'forbidden' };
  return { ok: true, policy: await saveTicketSlaPolicy(user.id, policy) };
}
