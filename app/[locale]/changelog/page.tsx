import { getTranslations, setRequestLocale } from 'next-intl/server';
import { staticPageMetadata, staticPageText } from '@/lib/seo-pages';
import { absoluteUrl, breadcrumbLd, graphLd, jsonLdString, localePath, SEO_LOCALES } from '@/lib/seo';
import { CHANGELOG_PAGE_SIZE, changelogPageCount, changelogPagePath, parseChangelogPage } from '@/lib/changelog-pagination';
import { Link } from '@/i18n/navigation';
import ChangelogList from '@/components/ChangelogList';
import { getUnifiedChangelog } from '@/lib/changelog';
import { boardItemPath } from '@/lib/board-paths';
import { isProductKey } from '@/lib/product-taxonomy';
import { notFound } from 'next/navigation';
import '@/styles/changelog.css';

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ product?: string; page?: string | string[] }>;
}) {
  const { locale } = await props.params;
  const { product, page: rawPage } = await props.searchParams;
  const t = await getTranslations({ locale, namespace: 'changelog' });
  const feed = { 'application/atom+xml': [{ url: `/${locale}/changelog/feed.xml`, title: t('feedTitle') }] };
  const page = parseChangelogPage(rawPage) ?? 1;
  // Con filtro de app, el canónico sigue siendo /changelog (mismas versiones, recortadas).
  if (page === 1 || isProductKey(product)) return staticPageMetadata('changelog', locale, { alternates: { types: feed } });
  // Las páginas viejas son canónicas de sí mismas, con título propio y hreflang a la misma página.
  const meta = await staticPageMetadata('changelog', locale);
  const title = t('metaTitlePage', { page });
  const at = (l: string) => changelogPagePath(localePath(l, '/changelog'), page);
  return {
    ...meta,
    title: { absolute: `${title} · zerosoft` },
    alternates: {
      canonical: at(locale),
      languages: { ...Object.fromEntries(SEO_LOCALES.map((l) => [l, at(l)])), 'x-default': at('en') },
      types: feed,
    },
    openGraph: { ...meta.openGraph, title, url: at(locale) },
  };
}

/**
 * Changelog público. ?product=cal filtra. Fuente: content/changelog.ts +
 * entradas publicadas desde el admin (changelog_entries), ordenadas por fecha.
 */
export default async function ChangelogPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ product?: string; page?: string | string[] }>;
}) {
  const { locale } = await props.params;
  const { product, page: rawPage } = await props.searchParams;
  const page = parseChangelogPage(rawPage);
  if (page === null) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'changelog' });
  const tb = await getTranslations({ locale, namespace: 'feedbackBoard.nav' });
  const filter = isProductKey(product) ? product : null;
  const entries = await getUnifiedChangelog();
  // Una página de más da 404 antes de empezar a mandar HTML.
  if (page > changelogPageCount(filter ? entries.filter((e) => e.products.includes(filter)).length : entries.length)) notFound();
  const seoText = await staticPageText('changelog', locale);
  const ld = graphLd([
    breadcrumbLd(locale, [
      { name: 'zerosoft', path: '' },
      { name: seoText.title, path: '/changelog' },
    ]),
    { '@type': 'CollectionPage', name: seoText.title, description: seoText.description, url: absoluteUrl(localePath(locale, '/changelog')), inLanguage: locale },
  ]);


  return (
    <main className="container cl-main">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
      <header className="read-hero">
        <h1 className="read-title">
          {t('title')} <span className="dim">{t('titleDim')}</span>
        </h1>
        <p className="read-intro">{t('intro')}</p>
        <div className="read-actions">
          <a className="btn btn-secondary btn-sm" href={`/${locale}/changelog/feed.xml`}>
            {t('rss')}
          </a>
          <Link className="btn btn-secondary btn-sm" href="/feedback-board/roadmap">
            {tb('roadmap')}
          </Link>
          <Link className="btn btn-secondary btn-sm" href="/feedback-board">
            {t('feedback')}
          </Link>
        </div>
      </header>

      <ChangelogList
        locale={locale}
        entries={entries}
        filter={filter}
        filterHref={(p) => (p ? `/${locale}/changelog?product=${p}` : `/${locale}/changelog`)}
        itemHref={(id, title) => boardItemPath(locale, false, id, title)}
        page={page}
        pageHref={(n) => changelogPagePath(`/${locale}/changelog`, n, filter)}
      />

      {!filter && page * CHANGELOG_PAGE_SIZE >= entries.length && <p className="cl-end">{t('endNote')}</p>}

      <div className="cl-cta">
        <div>
          <h2 className="cl-cta-title">{t('ctaTitle')}</h2>
          <p className="cl-cta-body">{t('ctaBody')}</p>
        </div>
        <Link className="btn btn-invert-solid" href="/feedback-board/new">
          {t('ctaButton')}
        </Link>
      </div>
    </main>
  );
}
