'use server';

import { redirect } from 'next/navigation';
import { isAdminEmail } from '@/lib/feedback';
import { findAccount, suspendAccount, unsuspendAccount } from '@/lib/account-suspension';
import { resumeOutbound, setOutboundTrusted } from '@/lib/outbound-guard';
import { setPlatformApp } from '@/lib/workspace-apps';
import { recordSecurityEvent } from '@/lib/account-security';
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

/** Reanuda el correo de salida de un workspace en pausa (por volumen raro o por reportes). */
export async function resumeOutboundAction(formData: FormData): Promise<void> {
  const { locale, staffId } = await staff(formData);
  const account = await findAccount(String(formData.get('target') ?? ''));
  if (!account) back(locale, { error: 'not_found' });
  if (!(await resumeOutbound(account.id))) back(locale, { error: 'not_paused' });
  await recordSecurityEvent({ userId: staffId, action: 'outbound.resumed', target: account.id });
  back(locale, { done: 'resumed' });
}

/** Marca un workspace de confianza (sin el tope de los nuevos) o se lo saca. */
export async function trustAction(formData: FormData): Promise<void> {
  const { locale, staffId } = await staff(formData);
  const account = await findAccount(String(formData.get('target') ?? ''));
  if (!account) back(locale, { error: 'not_found' });
  const trusted = formData.get('trusted') !== '0';
  await setOutboundTrusted(account.id, trusted);
  await recordSecurityEvent({ userId: staffId, action: trusted ? 'outbound.trusted' : 'outbound.untrusted', target: account.id });
  back(locale, { done: trusted ? 'trusted' : 'untrusted' });
}

/** Habilita Sign (en pausa) para un workspace, o lo vuelve a cerrar. */
export async function signAccessAction(formData: FormData): Promise<void> {
  const { locale, staffId } = await staff(formData);
  const account = await findAccount(String(formData.get('target') ?? ''));
  if (!account) back(locale, { error: 'not_found' });
  const on = formData.get('on') !== '0';
  await setPlatformApp(account.id, 'sign', on, staffId);
  await recordSecurityEvent({ userId: staffId, action: on ? 'platform_app.on' : 'platform_app.off', target: account.id, meta: { app: 'sign' } });
  back(locale, { done: on ? 'signOn' : 'signOff' });
}
