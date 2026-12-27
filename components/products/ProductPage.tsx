import type { ComponentType, ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { PRODUCT_CONFIG, isComingSoon, isNativeApp, productSource, type SiteProductKey as ProductKey, productHref } from '@/lib/products';
import Icon from '@/components/site/Icon';
import WaitlistForm from '@/components/waitlist/WaitlistForm';
import { waitlistLabels } from '@/components/waitlist/labels';
import '@/styles/waitlist.css';
import { GITHUB_URL, HAS_API, PRODUCT_PAGES, SECTION_IDS, type PageSection } from '@/components/site/catalog';
import SectionSign from '@/components/site/SectionSign';
import HeroVisual from '@/components/site/HeroVisual';
import CloudPricing from '@/components/site/CloudPricing';
import ProductLinks from '@/components/site/ProductLinks';
import { ZeroEdge } from '@/components/zero/ZeroTexture';
import BrowserFrame from './BrowserFrame';
import ProductSectionNav from './ProductSectionNav';
import FeatureParity from './FeatureParity';
import { PARITY } from '@/content/feature-parity';
import { loc } from '@/lib/feature-parity';
import { breadcrumbLd, faqLd, graphLd, jsonLdString, softwareLd } from '@/lib/seo';
import { comparisonFor } from '@/lib/compare';
import { categoryForApp, categoryPath } from '@/lib/software-directory';
import VideoPlayer from '@/components/VideoPlayer';
import LinkMockup from './mockups/LinkMockup';
import TrackMockup from './mockups/TrackMockup';
import CrmMockup from './mockups/CrmMockup';
import CalMockup from './mockups/CalMockup';
import DocsMockup from './mockups/DocsMockup';
import ChatMockup from './mockups/ChatMockup';
import AgentsMockup from './mockups/AgentsMockup';
import FlowMockup from './mockups/FlowMockup';
import RobotsMockup from './mockups/RobotsMockup';
import GroupsMockup from './mockups/GroupsMockup';
import NotesMockup from './mockups/NotesMockup';
import BoardMockup from './mockups/BoardMockup';
import VoiceMockup from './mockups/VoiceMockup';
import RecMockup from './mockups/RecMockup';
import TalkMockup from './mockups/TalkMockup';
import DesignMockup from './mockups/DesignMockup';
import ShopMockup from './mockups/ShopMockup';
import AnalyticsMockup from './mockups/AnalyticsMockup';
import BiMockup from './mockups/BiMockup';
import SocialMockup from './mockups/SocialMockup';
import HiringMockup from './mockups/HiringMockup';
import PeopleMockup from './mockups/PeopleMockup';
import BooksMockup from './mockups/BooksMockup';
import TimeMockup from './mockups/TimeMockup';
import CrewMockup from './mockups/CrewMockup';
import RelayMockup from './mockups/RelayMockup';
import BrowserMockup from './mockups/BrowserMockup';
import SignMockup from './mockups/SignMockup';
import FormsMockup from './mockups/FormsMockup';
import SendMockup from './mockups/SendMockup';
import InboxMockup from './mockups/InboxMockup';
import CallsMockup from './mockups/CallsMockup';
import FleetMockup from './mockups/FleetMockup';
import DesktopCta from '@/components/site/DesktopCta';
import DesktopHud from '@/components/site/DesktopHud';

/** Apps a las que la app de escritorio les suma algo concreto (copy en pages.json, product.desktop.<key>). */
const DESKTOP_PRODUCTS: readonly ProductKey[] = ['voice', 'talk', 'track', 'notes'];

const MOCKUPS: Record<ProductKey, ComponentType> = {
  link: LinkMockup,
  track: TrackMockup,
  crm: CrmMockup,
  cal: CalMockup,
  docs: DocsMockup,
  chat: ChatMockup,
  agents: AgentsMockup,
  flow: FlowMockup,
  robots: RobotsMockup,
  groups: GroupsMockup,
  notes: NotesMockup,
  board: BoardMockup,
  voice: VoiceMockup,
  rec: RecMockup,
  talk: TalkMockup,
  design: DesignMockup,
  shop: ShopMockup,
  pulse: AnalyticsMockup,
  analytics: BiMockup,
  social: SocialMockup,
  hiring: HiringMockup,
  people: PeopleMockup,
  books: BooksMockup,
  sign: SignMockup,
  forms: FormsMockup,
  send: SendMockup,
  inbox: InboxMockup,
  calls: CallsMockup,
  fleet: FleetMockup,
  time: TimeMockup,
  crew: CrewMockup,
  relay: RelayMockup,
  browser: BrowserMockup,
};

/** URL de la barra en la vista del producto: las apps web van en zerosoft.ai; el navegador muestra una página cualquiera. */
const SHOT_URL: Partial<Record<ProductKey, string>> = { browser: 'en.wikipedia.org/wiki/Web_browser' };

const STEP_IDS = ['s1', 's2', 's3'] as const;

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

/**
 * Página de producto. Una sola plantilla para todas las apps: el orden de los
 * bloques, la cantidad de features y la forma de la lista salen de
 * components/site/catalog.ts (PRODUCT_PAGES). El color del producto tiñe el
 * cero del primer viewport y el índice de secciones (ProductSectionNav). El
 * copy vive en messages/<locale>/pages.json (products.<key> y product.*).
 *
 * Las apps "Próximamente" (status: 'coming_soon' en lib/products.ts) lo dicen
 * arriba del título, muestran la vista como boceto y en vez de llevar a la app
 * ofrecen la lista de espera (email y, opcional, para qué la usarías).
 */
export default async function ProductPage({ locale, product }: { locale: string; product: ProductKey }) {
  const t = await getTranslations({ locale, namespace: 'pages' });
  const tcm = await getTranslations({ locale, namespace: 'common' });
  const tv = await getTranslations({ locale, namespace: 'videos' });
  const tc = await getTranslations({ locale, namespace: 'pages.compare' });
  // Las apps nativas (el navegador) no tienen páginas /compare: hablan de servidor propio y de zerosoft Cloud.
  const native = isNativeApp(product);
  const comparison = native ? null : comparisonFor(product);
  // Su propio repositorio (el navegador) o el de zerosoft, para hostearlo vos.
  const source = productSource(product);
  const sourceHref = source ?? GITHUB_URL;
  const sourceLabel = source ? t('product.source') : t('product.selfHost');
  // La categoría del directorio (/software/<slug>) con las otras opciones, open source y pagas.
  const category = categoryForApp(product);

  const cfg = PRODUCT_CONFIG[product];
  const spec = PRODUCT_PAGES[product];
  const Mockup = MOCKUPS[product];
  const p = `products.${product}`;
  const rival = t(`${p}.compare.rival`);
  const building = isComingSoon(product);
  // Próximamente no hay app para probar: las acciones llevan a la lista de espera.
  const primaryHref = building ? '#waitlist' : cfg.launch;
  const waitLabels = building ? await waitlistLabels(locale, cfg.name) : null;

  const sign = (key: PageSection, title: ReactNode, sub?: ReactNode) => (
    <SectionSign id={`h-${SECTION_IDS[key]}`} title={title} sub={sub} product={product} />
  );

  const blocks: Record<PageSection, () => ReactNode> = {
    shot: () => (
      <section className="lp-section" id={SECTION_IDS.shot} key="shot" aria-labelledby={`h-${SECTION_IDS.shot}`}>
        {sign('shot', t('product.shotTitle', { name: cfg.name }))}
        <div className="container">
          <BrowserFrame url={SHOT_URL[product] ?? `zerosoft.ai/app/${cfg.path}`}>
            <Mockup />
          </BrowserFrame>
          <p className="pd-shot-note lp-proof-foot">
            {building ? (
              <span className="fig-cap">{t('product.building.shotFig', { name: cfg.name.toLowerCase() })}</span>
            ) : (
              <>
                <span className="fig-cap">{t('product.shotFig', { name: cfg.name.toLowerCase() })}</span>
                <Link href={cfg.launch} className="lp-textlink">
                  {t('product.launch', { name: cfg.name })} <Icon name="arrow" size={14} />
                </Link>
              </>
            )}
          </p>
        </div>
      </section>
    ),

    features: () => (
      <section
        className={`lp-section pd-features pd-features--${spec.featureLayout}`}
        id={SECTION_IDS.features}
        key="features"
        aria-labelledby={`h-${SECTION_IDS.features}`}
      >
        {sign('features', t(`${p}.featuresTitle`), t(`${p}.featuresTitleDim`))}
        <div className="container">
          <ul className="pd-feat-list">
            {ids('f', spec.features).map((id) => (
              <li className="pd-feat" key={id}>
                <h3>{t(`${p}.${id}.t`)}</h3>
                <p>{t(`${p}.${id}.d`)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    ),

    // Paridad contra el competidor y la tabla de todo lo incluido (content/feature-parity).
    parity: () => (
      <section className="lp-section pd-parity" id={SECTION_IDS.parity} key="parity" aria-labelledby={`h-${SECTION_IDS.parity}`}>
        {sign(
          'parity',
          t('product.parity.sectionTitle', { name: cfg.name, competitor: PARITY[product].competitor }),
          t('product.parity.sectionTitleDim'),
        )}
        {building && <p className="container pd-parity-soon">{t('product.building.parityNote', { name: cfg.name })}</p>}
        <FeatureParity locale={locale} product={product} headingId={`h-${SECTION_IDS.parity}`} />
        {(comparison || category) && (
          <p className="container pd-compare-links">
            {comparison && (
              <>
                <Link href={`/compare/${comparison.vsSlug}`} className="parity-link">
                  {tc('index.vsLink', { name: cfg.name, competitor: comparison.competitor })} <Icon name="arrow" size={14} />
                </Link>
                <Link href={`/compare/${comparison.altSlug}`} className="parity-link">
                  {tc('index.altLink', { name: cfg.name, competitor: comparison.competitor })} <Icon name="arrow" size={14} />
                </Link>
              </>
            )}
            {category && (
              <Link href={categoryPath(category.slug)} className="parity-link" data-testid="product-directory-link">
                {t('directory.productLink', { title: loc(category.title, locale) })} <Icon name="arrow" size={14} />
              </Link>
            )}
          </p>
        )}
      </section>
    ),

    // Los tres pasos, numerados como un contador de terminal (1 / 3).
    how: () => (
      <section className="lp-section pd-how" id={SECTION_IDS.how} key="how" aria-labelledby={`h-${SECTION_IDS.how}`}>
        {sign('how', t('product.howTitle'))}
        <div className="container">
          <ol className="pd-steps">
            {STEP_IDS.map((id, i) => (
              <li className="pd-step" key={id}>
                <span className="pd-step-mark" aria-hidden="true">
                  {i + 1} / {STEP_IDS.length}
                </span>
                <h3>{t(`${p}.steps.${id}.t`)}</h3>
                <p>{t(`${p}.steps.${id}.d`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    ),

    video: () => (
      <section className="lp-section" id={SECTION_IDS.video} key="video" aria-labelledby={`h-${SECTION_IDS.video}`}>
        {sign('video', tv('embedTitleDim'))}
        <div className="container lp-tour">
          <div className="lp-video">
            <VideoPlayer
              src={`/videos/${product}.mp4`}
              poster={`/videos/${product}.jpg`}
              title={tv(`items.${product}.title`)}
              autoPlayOnVisible
            />
          </div>
          <div className="lp-tour-side">
            <p className="lp-lede">{tv(`items.${product}.desc`)}</p>
            <p className="lp-video-note">
              {tv('note')} <Link href="/videos">{tv('allVideos')}</Link>
            </p>
          </div>
        </div>
      </section>
    ),

    // La cuenta: el rival a precio de lista contra la placa de $0.
    compare: () => (
      <section
        className="lp-section pd-compare"
        id={SECTION_IDS.compare}
        key="compare"
        aria-labelledby={`h-${SECTION_IDS.compare}`}
      >
        {sign('compare', t('product.compareTitle', { rival }), t('product.compareTitleDim'))}
        <div className="container pd-compare-inner">
          <div className="pd-compare-today">
            <p className="pd-compare-label">{t('product.compareToday')}</p>
            <dl className="pd-compare-rows">
              <div className="pd-compare-row">
                <dt>{rival}</dt>
                <dd className="data">
                  {t(`${p}.compare.price`)} {t(`${p}.compare.per`)}
                </dd>
              </div>
              <div className="pd-compare-row">
                <dt>{t.has(`${p}.compare.teamLabel`) ? t(`${p}.compare.teamLabel`) : t('product.compareTeam')}</dt>
                <dd className="data pd-compare-big">
                  {t(`${p}.compare.team`)} {t('product.compareYear')}
                </dd>
              </div>
            </dl>
            <p className="pd-compare-note">{t(`${p}.compare.note`)}</p>
          </div>
          <div className="pd-compare-zero">
            <p className="pd-compare-label">{building ? t('product.building.compareZero') : t('product.compareZero')}</p>
            <span className="pd-compare-num">{t(`${p}.compare.zero`)}</span>
            <dl className="zero-receipt">
              <div>
                <dt>{building ? t('product.building.zeroApp', { name: cfg.name }) : t('product.zeroApp', { name: cfg.name })}</dt>
                <dd>{t(`${p}.compare.zero`)}</dd>
              </div>
              <div>
                <dt>
                  {t.has(`${p}.compare.teamLabel`) ? t(`${p}.compare.teamLabel`) : t('product.compareTeam')}{' '}
                  {t('product.compareYear')}
                </dt>
                <dd>{t(`${p}.compare.zero`)}</dd>
              </div>
              <div>
                <dt>{t('product.zeroLicense')}</dt>
                <dd>AGPLv3</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    ),

    model: () => (
      <section className="lp-section" id={SECTION_IDS.model} key="model" aria-labelledby={`h-${SECTION_IDS.model}`}>
        {sign('model', tcm('pricing.title'), tcm('pricing.titleDim'))}
        <div className="container">
          <p className="lp-lede lp-lede-block">{tcm('pricing.lead')}</p>
          <CloudPricing headingId={`h-${SECTION_IDS.model}`} />
        </div>
      </section>
    ),

    faq: () => (
      <section className="lp-section" id={SECTION_IDS.faq} key="faq" aria-labelledby={`h-${SECTION_IDS.faq}`}>
        {sign('faq', t('product.faqTitle', { name: cfg.name }), building ? t('product.building.faqTitleDim') : t('product.faqTitleDim'))}
        <div className="container">
          <div className="faq">
            {ids('f', spec.faqs).map((id) => (
              <details className="faq-item" key={id}>
                <summary>
                  {t(`${p}.faq.${id}.q`)}
                  <span className="faq-plus" aria-hidden="true" />
                </summary>
                <p className="faq-a">{t(`${p}.faq.${id}.a`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    ),
  };

  // Qué suma la app de escritorio a esta app, después de las funciones (solo donde suma algo).
  const desktopBlock = () => {
    const d = `product.desktop.${product}`;
    return (
      <section className="lp-section pd-desktop" id="desktop" key="desktop" aria-labelledby="h-desktop" data-testid="product-desktop">
        <SectionSign id="h-desktop" title={t(`${d}.title`)} sub={t('product.desktop.titleDim')} product={product} />
        <div className={`container ${product === 'voice' ? 'lp-split' : 'pd-desktop-inner'}`}>
          <div className="lp-split-text">
            <p className="lp-lede">{t(`${d}.lede`)}</p>
            <ul className="dev-list">
              {(['b1', 'b2'] as const).map((b) => (
                <li key={b}>
                  <strong>{t(`${d}.${b}t`)}</strong>
                  <p>{t(`${d}.${b}`)}</p>
                </li>
              ))}
            </ul>
            <div className="lp-desktop-actions">
              <DesktopCta
                from="product"
                locale={locale}
                className="btn btn-secondary"
                labels={{ generic: tcm('home.desktop.cta'), mac: tcm('home.desktop.ctaMac'), win: tcm('home.desktop.ctaWin') }}
              />
              <Link className="lp-textlink" href="/download">
                {tcm('home.desktop.more')} <Icon name="arrow" size={14} />
              </Link>
            </div>
            <p className="lp-desktop-note">{tcm('home.desktop.note')}</p>
          </div>
          {product === 'voice' && (
            <div className="lp-split-code">
              <DesktopHud
                labels={{
                  window: tcm('home.desktop.fig.window'),
                  to: tcm('home.desktop.fig.to'),
                  subject: tcm('home.desktop.fig.subject'),
                  body: tcm('home.desktop.fig.body'),
                  listening: tcm('home.desktop.fig.listening'),
                  hint: tcm('home.desktop.fig.hint'),
                  caption: tcm('home.desktop.fig.caption'),
                  alt: tcm('home.desktop.fig.alt'),
                }}
              />
            </div>
          )}
        </div>
      </section>
    );
  };
  const withDesktop = !building && DESKTOP_PRODUCTS.includes(product);

  const sections = spec.sections.map((s) => ({ id: SECTION_IDS[s], label: t(`product.nav.${s}`) }));

  // JSON-LD: la app con su oferta real, las migas y las preguntas que se ven en la página.
  const software = softwareLd({
    locale,
    name: `zerosoft ${cfg.name}`,
    description: t(`${p}.meta.description`),
    path: productHref(product),
    image: `/api/og/product/${product}/${locale}`,
    features: PARITY[product].rows.filter((r) => r.status !== 'missing').map((r) => loc(r.label, locale)),
  });
  // El navegador todavía no tiene versión para bajar: solo Mac, su repositorio y ninguna oferta.
  const { offers, ...softwareBase } = software;
  const ld = graphLd([
    native ? { ...softwareBase, applicationCategory: 'BrowserApplication', operatingSystem: 'macOS', codeRepository: sourceHref } : { ...softwareBase, offers },
    breadcrumbLd(locale, [
      { name: 'zerosoft', path: '' },
      { name: tcm('header.products'), path: '/products' },
      { name: cfg.name, path: productHref(product) },
    ]),
    ...(spec.sections.includes('faq')
      ? [faqLd(ids('f', spec.faqs).map((id) => ({ q: t(`${p}.faq.${id}.q`), a: t(`${p}.faq.${id}.a`) })))]
      : []),
  ]);

  return (
    <main className={`pd-page card-${product}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(ld) }} />
      {/* Primer viewport: el producto y su línea encendida en el plano. */}
      <section className="pd-hero" aria-labelledby="pd-title">
        <div className="pd-hero-text">
          <nav className="pd-crumbs" aria-label={t('product.crumbs')}>
            <Link href="/products">{tcm('header.products')}</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{cfg.name}</span>
          </nav>
          {building && <p className="pd-building">{t('product.building.badge')}</p>}
          <h1 id="pd-title" className="pd-title">
            <span className="pd-title-name">{cfg.name}</span>
            <span className="pd-tagline">
              {building ? t('product.building.tagline', { rival }) : t('product.alternative', { rival })}
            </span>
          </h1>
          <p className="pd-sub">{t(`${p}.hero.sub`)}</p>
          {building && waitLabels ? (
            <div className="pd-waitlist" id="waitlist">
              <p className="pd-waitlist-lead">{t('product.building.waitlistLead', { name: cfg.name })}</p>
              <WaitlistForm app={product} locale={locale} signedIn={false} labels={waitLabels} compact />
              <p className="pd-waitlist-more">
                <Link href="/feedback-board/roadmap" className="lp-textlink">
                  {t('product.building.roadmap')}
                </Link>
                {source && (
                  <>
                    {' · '}
                    <a href={source} className="lp-textlink" target="_blank" rel="noreferrer">
                      {sourceLabel}
                    </a>
                  </>
                )}
              </p>
            </div>
          ) : (
            <div className="pd-actions">
              <Link className="btn btn-primary btn-lg" href={primaryHref}>
                {t('product.launch', { name: cfg.name })}
              </Link>
              <a className="btn btn-secondary btn-lg" href={sourceHref} target="_blank" rel="noreferrer">
                <Icon name="github" size={16} /> {sourceLabel}
              </a>
              {HAS_API.includes(product) && (
                <Link className="btn btn-ghost btn-lg" href="/docs">
                  <Icon name="code" size={16} /> {t('product.apiDocs')}
                </Link>
              )}
            </div>
          )}
        </div>
        <HeroVisual
          focus={product}
          className="pd-hero-map"
          caption={t(`product.heroFig.${product}`)}
          hint={product === 'link' ? t('product.heroFigHint') : undefined}
        />
      </section>

      <ProductSectionNav product={product} sections={sections} label={t('product.navLabel', { name: cfg.name })} />

      {spec.sections.map((s) => (s === 'features' && withDesktop ? [blocks[s](), desktopBlock()] : blocks[s]()))}

      {/* Cierre: la página se vuelve tinta, de a ceros, y la banda con las once apps. */}
      <ZeroEdge />
      <section className="lp-end" aria-labelledby="h-end">
        <div className="container lp-end-inner">
          <h2 id="h-end">
            {building ? t('product.building.ctaTitle', { name: cfg.name }) : t(`${p}.cta.title1`)}
            <br />
            <span>{building ? t('product.building.ctaTitleDim') : t(`${p}.cta.title2`)}</span>
          </h2>
          <p className="lp-end-sub">{building ? t('product.building.ctaSub', { name: cfg.name }) : t(`${p}.cta.sub`)}</p>
          <div className="lp-ctas">
            {building ? (
              <a className="btn btn-invert-solid btn-lg" href="#waitlist">
                {t('product.building.join')}
              </a>
            ) : (
              <Link className="btn btn-invert-solid btn-lg" href={primaryHref}>
                {t(`${p}.cta.button`)}
              </Link>
            )}
            <a className="btn btn-invert btn-lg" href={sourceHref} target="_blank" rel="noreferrer" data-testid="product-source">
              <Icon name="github" size={16} /> {sourceLabel}
            </a>
          </div>
          <ProductLinks label={tcm('header.products')} current={product} />
        </div>
      </section>
    </main>
  );
}
