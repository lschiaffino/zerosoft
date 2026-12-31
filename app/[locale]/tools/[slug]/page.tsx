import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import Icon from '@/components/site/Icon';
import ToolComponent from '@/components/tools/ToolComponent';
import { pageMetadata } from '@/lib/seo';
import { PRODUCT_NAMES } from '@/components/site/catalog';
import { getTool, jsonLd, relatedTools, siteUrl, TOOLS } from '@/lib/tools/registry';
import '@/styles/tools.css';
import { productHref } from '@/lib/products';

type Params = { locale: string; slug: string };

export function generateStaticParams() {
  return TOOLS.map((tool) => ({ slug: tool.slug }));
}

export const dynamicParams = false;

export async function generateMetadata(props: { params: Promise<Params> }) {
  const { locale, slug } = await props.params;
  const tool = getTool(slug);
  if (!tool) return {};
  const t = await getTranslations({ locale, namespace: `tools.items.${slug}` });
  return pageMetadata({
    locale,
    path: `/tools/${slug}`,
    title: t('metaTitle'),
    description: t('metaDescription'),
    image: `/api/og/tool/${slug}/${locale}`,
  });
}

interface Faq {
  q: string;
  a: string;
}

/** Guía opcional debajo de la herramienta: pasos concretos para la tarea que busca la gente. */
interface Guide {
  title: string;
  intro?: string;
  steps: { h: string; p: string }[];
}

export default async function ToolPage(props: { params: Promise<Params> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const tool = getTool(slug);
  if (!tool) notFound();
  const t = await getTranslations({ locale, namespace: 'tools' });
  const item = (k: string) => t(`items.${slug}.${k}`);
  const faq = t.raw(`items.${slug}.faq`) as Faq[];
  const guide = t.has(`items.${slug}.guide`) ? (t.raw(`items.${slug}.guide`) as Guide) : null;
  const base = siteUrl();
  const url = `${base}/${locale}/tools/${slug}`;
  const kind = tool.ai ? 'ai' : tool.server ? 'server' : 'local';

  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: item('name'),
      description: item('metaDescription'),
      url,
      inLanguage: locale,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@type': 'Organization', name: 'zerosoft', url: base },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: t('common.label'), item: `${base}/${locale}/tools` },
        { '@type': 'ListItem', position: 2, name: item('name'), item: url },
      ],
    },
  ];

  const productLink = tool.product ? productHref(tool.product) : '/products';
  const productName = tool.product ? PRODUCT_NAMES[tool.product] : 'zerosoft';

  return (
    <main className={`tool-page card-${tool.accent}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <section className="tool-hero container">
        <nav className="tool-crumbs" aria-label={t('common.label')}>
          <Link href="/tools">{t('common.label')}</Link>
          <span aria-hidden="true">/</span>
          <span>{t(`hub.groups.${tool.group}.title`)}</span>
        </nav>
        <h1 className="tool-title">{item('title')}</h1>
        <p className="tool-sub">{item('sub')}</p>
        <p className="tool-meta">
          <span>{t('common.free')}</span>
          <span>{t(`common.kind.${kind}`)}</span>
        </p>
      </section>

      <section className="tool-body container">
        <ToolComponent slug={slug} />
      </section>

      {guide && (
        <section className="tool-guide container" data-testid="tool-guide">
          <h2 className="tool-h2">{guide.title}</h2>
          {guide.intro && <p className="tool-guide-intro">{guide.intro}</p>}
          <ol className="tool-guide-steps">
            {guide.steps.map((s) => (
              <li key={s.h}>
                <h3>{s.h}</h3>
                <p>{s.p}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="tool-cta container">
        <div className="tool-cta-inner">
          <div>
            <h2>{item('ctaTitle')}</h2>
            <p>{item('ctaBody')}</p>
          </div>
          <div className="tool-cta-actions">
            <Link className="btn btn-primary" href="/app">
              {t('common.saveInZerosoft')}
            </Link>
            <Link className="lp-textlink" href={productLink}>
              {t('common.seeProduct', { product: productName })} <Icon name="arrow" size={14} />
            </Link>
          </div>
        </div>
      </section>

      <section className="tool-faq container">
        <h2 className="tool-h2">{t('common.faqTitle')}</h2>
        <div className="tool-faq-list">
          {faq.map((f) => (
            <details key={f.q} className="tool-faq-item">
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="tool-related container">
        <h2 className="tool-h2">{t('common.relatedTitle')}</h2>
        <ul className="tools-rows">
          {relatedTools(slug).map((r) => (
            <li key={r.slug} className={`tools-row card-${r.accent}`}>
              <Link href={`/tools/${r.slug}`} className="tools-row-link tools-row-compact">
                <span className="tools-name">{t(`items.${r.slug}.name`)}</span>
                <span className="tools-line">{t(`items.${r.slug}.short`)}</span>
                <Icon name="arrow" size={16} />
              </Link>
            </li>
          ))}
        </ul>
        <p className="tool-all">
          <Link className="lp-textlink" href="/tools">
            {t('common.allTools')} <Icon name="arrow" size={14} />
          </Link>
        </p>
      </section>
    </main>
  );
}
