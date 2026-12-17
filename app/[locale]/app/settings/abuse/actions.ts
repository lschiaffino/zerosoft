'use server';

import { redirect } from 'next/navigation';
import { isAdminEmail } from '@/lib/feedback';
import { suspendAccount, unsuspendAccount } from '@/lib/account-suspension';
import { requireUser } from '@/lib/session';

/** Staff (ADMIN_EMAILS) o fuera. Devuelve el locale y el id real de quien actúa. */
async function staff(formData: FormData): Promise<{ locale: string; staffId: string }> {
  const locale = (['en', 'es', 'pt'] as const).find((l) => l === formData.get('locale')) ?? 'en';
  const user = await requireUser(locale);
  const me = user.actingUser ?? user;
  if (!isAdminEmail(me.email)) redirect(`/${locale}/app`);
  return { locale, staffId: me.id };
}

function back(locale: string, q: Record<string, string>): never {
  redirect(`/${locale}/app/settings/abuse?${new URLSearchParams(q).toString()}`);
}

/** Admin › Abuso: suspende una cuenta por email o id (queda en el registro de seguridad). */
export async function suspendAction(formData: FormData): Promise<void> {
  const { locale, staffId } = await staff(formData);
  const res = await suspendAccount({ target: String(formData.get('target') ?? ''), reason: String(formData.get('reason') ?? ''), staffId });
  if (!res.ok) back(locale, { error: res.error });
  back(locale, { done: 'suspended', voided: String(res.voided) });
}

export async function unsuspendAction(formData: FormData): Promise<void> {
  const { locale, staffId } = await staff(formData);
  const res = await unsuspendAccount({ target: String(formData.get('target') ?? ''), staffId });
  if (!res.ok) back(locale, { error: res.error });
  back(locale, { done: 'unsuspended' });
}
