'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { recordAbuseReport } from '@/lib/abuse-reports';
import { ipFromHeaders } from '@/lib/email-login';

/** Guarda el reporte (sin cuenta) y vuelve a la página con el resultado. */
export async function reportAbuseAction(formData: FormData): Promise<void> {
  const locale = (['en', 'es', 'pt'] as const).find((l) => l === formData.get('locale')) ?? 'en';
  const token = String(formData.get('t') ?? '');
  const ip = ipFromHeaders(Object.fromEntries((await headers()).entries()));
  const res = await recordAbuseReport({ token, ip, reason: String(formData.get('reason') ?? '') });
  const q = new URLSearchParams({ t: token, ...(res.ok ? { done: '1' } : { error: res.error }) });
  redirect(`/${locale}/report-abuse?${q.toString()}`);
}
