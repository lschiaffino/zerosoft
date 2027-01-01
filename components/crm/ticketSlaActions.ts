'use server';

import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { sanitizeSlaHours, saveTicketSlaHours, saveTicketSlaPolicy, type SlaBusinessHours, type SlaPolicy } from '@/lib/crm-ticket-sla';

/**
 * Ajustes › Ventas › SLAs de tickets: solo admins guardan la política del workspace y, si viene
 * `hours`, el horario laboral (null = las 24 horas). Un horario que no sirve no guarda nada.
 */
export async function saveTicketSlasAction(
  policy: unknown,
  hours?: unknown,
): Promise<{ ok: true; policy: SlaPolicy; hours: SlaBusinessHours | null } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: 'unauthorized' };
  if (!isWorkspaceAdmin(user)) return { ok: false, error: 'forbidden' };
  if (hours !== undefined && hours !== null && !sanitizeSlaHours(hours)) return { ok: false, error: 'invalid_sla_hours' };
  const saved = await saveTicketSlaPolicy(user.id, policy);
  const savedHours = hours === undefined ? null : await saveTicketSlaHours(user.id, hours);
  return { ok: true, policy: saved, hours: savedHours || null };
}
