import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireUser, userCanUseApp } from '@/lib/session';
import { comingSoonHref, PRODUCT_CONFIG } from '@/lib/products';
import { isStaff } from '@/lib/workspace-apps';
import { BROWSER_RELEASES_URL, latestBrowserDownload } from '@/lib/browser-release';
import ProductGlyph from '@/components/brand/ProductGlyph';
import '@/styles/waitlist.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'common.browserDownload' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * El navegador es una app de Mac. El staff de zerosoft (ADMIN_EMAILS) baja acá
 * la vista previa (último release de zerosoft-browser, prereleases incluidos);
 * el resto va a la lista de espera, como cualquier app "Próximamente". Las
 * subrutas (la sección 'settings' que lista Ajustes › Apps) llevan a la misma
 * página: todavía no hay nada que configurar.
 */
export default async function BrowserAppPage(props: { params: Promise<{ locale: string; zs?: string[] }> }) {
  const { locale, zs } = await props.params;
  const user = await requireUser(locale);
  const person = user.actingUser ?? user;
  if (!isStaff(person.email) || !userCanUseApp(user, 'browser')) redirect(`/${locale}${comingSoonHref('browser')}`);
  if (zs?.length) redirect(`/${locale}${PRODUCT_CONFIG.browser.launch}`);

  const [t, tProducts, download] = await Promise.all([
    getTranslations({ locale, namespace: 'common.browserDownload' }),
    getTranslations({ locale, namespace: 'common.products' }),
    latestBrowserDownload(),
  ]);

  return (
    <div className="app-page wait-page" data-testid="browser-download-page">
      <div className="wait-card card-browser">
        <p className="wait-kicker">
          <ProductGlyph product="browser" size={16} />
          <span>{PRODUCT_CONFIG.browser.name}</span>
          {download.version && <span className="wait-badge">{t('version', { version: download.version })}</span>}
        </p>
        <h1 className="wait-title">{t('title')}</h1>
        <p className="wait-desc">{tProducts('browser.desc')}</p>
        <p className="wait-lead">{t('lead')}</p>
        <div className="wait-actions">
          <a className="btn btn-primary" href={download.url} data-testid="browser-download" rel="noreferrer">
            {t('download')}
          </a>
          <a className="btn btn-secondary" href={BROWSER_RELEASES_URL} target="_blank" rel="noreferrer">
            {t('releases')}
          </a>
        </div>
        <p className="wait-privacy browser-note" data-testid="browser-download-note">
          {t.rich('note', { code: (chunks) => <code>{chunks}</code> })}
        </p>
      </div>
    </div>
  );
}
