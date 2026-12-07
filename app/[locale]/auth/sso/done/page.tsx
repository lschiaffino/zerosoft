import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { safeCallbackUrl } from '@/lib/hosts';
import ZeroTorus from '@/components/zero/ZeroTorus';
import Logo from '@/components/brand/Logo';
import SsoFinish from '@/components/auth/SsoFinish';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'common.auth.sso' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * Vuelta del IdP: el ACS ya validó la respuesta y dejó un ticket en una cookie httpOnly. Esta
 * página lo canjea por la sesión (signIn('saml')) y sigue a donde iba la persona.
 */
export default async function SsoDonePage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ callbackUrl?: string }> }) {
  const { locale } = await props.params;
  const { callbackUrl } = await props.searchParams;
  const base = (process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
  const target = safeCallbackUrl(callbackUrl, base) ?? `/${locale}/app/start`;
  const t = await getTranslations({ locale, namespace: 'common.auth.sso' });
  return (
    <main className="auth-page">
      <ZeroTorus interactive={false} className="zero-torus-bg" />
      <div className="auth-card">
        <Logo variant="symbol" tone="current" height={36} title="" />
        <h1>{t('title')}</h1>
        <SsoFinish target={target} failedHref={`/${locale}/auth/sso?error=sso_failed`} />
      </div>
    </main>
  );
}
