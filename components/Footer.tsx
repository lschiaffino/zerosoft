import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import LocaleSwitcher from './LocaleSwitcher';
import Icon from './site/Icon';
import { GITHUB_URL, PRODUCT_NAMES, SITE_PRODUCTS } from './site/catalog';
import Logo from './brand/Logo';
import ProductGlyph from './brand/ProductGlyph';
import { ZeroRule } from './zero/ZeroTexture';
import { downloadHref } from '@/lib/desktop-os';
import '@/styles/site.css';
import { productHref } from '@/lib/products';

/** Key pública del proyecto de Analytics del propio sitio (formato zsp_…). */
/** Herramientas gratis con link en el footer: las que tienen búsquedas en Search Console (slugs de lib/tools/registry.ts). */
const FOOTER_TOOLS = ['website-grader', 'business-name-generator', 'privacy-policy-generator', 'utm-builder'] as const;

const SITE_ANALYTICS_KEY = /^zsp_[a-z0-9]{10,64}$/.test(process.env.ZS_ANALYTICS_SITE_KEY ?? '') ? process.env.ZS_ANALYTICS_SITE_KEY! : null;

export default async function Footer({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'common.footer' });
  const tm = await getTranslations({ locale, namespace: 'common.meta' });
  const tr = await getTranslations({ locale, namespace: 'roadmap' });
  const tt = await getTranslations({ locale, namespace: 'tools' });

  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div className="footer-brand">
          <Link href="/" className="brand" aria-label="zerosoft.ai">
            <Logo tone="current" height={22} title="" />
          </Link>
          <p>{tm('tagline')}</p>
          <p className="footer-tagline">{t('tagline')}</p>
          <a className="footer-gh" href={GITHUB_URL} target="_blank" rel="noreferrer">
            <Icon name="github" size={14} />
            {t('starCta')}
          </a>
        </div>

        <div className="footer-col footer-col-products">
          <h4>{t('colProducts')}</h4>
          <ul>
            {SITE_PRODUCTS.map((k) => (
              <li key={k}>
                <Link href={productHref(k)}>
                  <ProductGlyph product={k} size={11} />
                  {PRODUCT_NAMES[k]}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Tres grupos en una columna en desktop (una columna más apretaba la marca). En pantallas
            angostas la columna se disuelve (display: contents) y cada grupo toma su celda: apilados
            dejaban un hueco de ~400 px al lado, frente a la lista corta de Desarrolladores. */}
        <div className="footer-col footer-col-stack" data-testid="footer-col-stack">
          <div className="footer-group">
            <h4>{t('colExplore')}</h4>
            <ul>
              <li>
                <Link href="/products">{t('allProducts')}</Link>
              </li>
              <li>
                <Link href="/compare">{t('compare')}</Link>
              </li>
              <li>
                <Link href="/software">{t('directory')}</Link>
              </li>
            </ul>
          </div>
          {/* Las herramientas que más se buscan, con link propio desde todo el sitio (antes solo el hub /tools las enlazaba). */}
          <div className="footer-group">
            <h4>{t('freeTools')}</h4>
            <ul data-testid="footer-tools">
              {FOOTER_TOOLS.map((slug) => (
                <li key={slug}>
                  <Link href={`/tools/${slug}`}>{tt(`items.${slug}.name`)}</Link>
                </li>
              ))}
              <li>
                <Link href="/tools">{t('allTools')}</Link>
              </li>
            </ul>
          </div>
          {/* La app de escritorio: cada link cuenta el clic y baja el instalador (lib/desktop-os.ts). */}
          <div className="footer-group">
            <h4>{t('colDownload')}</h4>
            <ul data-testid="footer-download">
              <li>
                <Link href="/download">{t('desktopApp')}</Link>
              </li>
              <li>
                <a href={downloadHref('footer', { os: 'mac-arm', locale })} rel="nofollow">
                  {t('dlMacArm')}
                </a>
              </li>
              <li>
                <a href={downloadHref('footer', { os: 'mac-intel', locale })} rel="nofollow">
                  {t('dlMacIntel')}
                </a>
              </li>
              <li>
                <a href={downloadHref('footer', { os: 'win', locale })} rel="nofollow">
                  {t('dlWin')}
                </a>
              </li>
              <li>
                <a href={`${GITHUB_URL}/releases`} target="_blank" rel="noreferrer">
                  {t('dlAll')}
                </a>
              </li>
              <li className="footer-note">{t('dlLinux')}</li>
            </ul>
          </div>
        </div>

        <div className="footer-col">
          <h4>{t('colDevelopers')}</h4>
          <ul>
            <li><Link href="/docs">{t('apiDocs')}</Link></li>
            <li><Link href="/docs/mcp" data-testid="footer-connect-claude">{t('connectClaude')}</Link></li>
            <li><Link href="/changelog">{t('changelog')}</Link></li>
            <li><Link href="/status">{t('status')}</Link></li>
            <li><a href={GITHUB_URL} target="_blank" rel="noreferrer">{t('github')}</a></li>
            <li>
              <a href={`${GITHUB_URL}#data-and-self-hosting`} target="_blank" rel="noreferrer">
                {t('selfHosting')}
              </a>
            </li>
          </ul>
        </div>

        <div className="footer-col">
          <h4>{t('colCompany')}</h4>
          <ul>
            <li><Link href="/#manifiesto">{t('manifesto')}</Link></li>
            <li><Link href="/blog">{t('blog')}</Link></li>
            <li><Link href="/videos">{t('videos')}</Link></li>
            <li><Link href="/feedback-board/roadmap">{tr('footerLink')}</Link></li>
            <li><Link href="/feedback-board">{t('feedback')}</Link></li>
            <li><a href="mailto:hola@zerosoft.ai">{t('contact')}</a></li>
          </ul>
        </div>

        <div className="footer-col">
          <h4>{t('colLegal')}</h4>
          <ul>
            <li><Link href="/terms">{t('terms')}</Link></li>
            <li><Link href="/privacy">{t('privacy')}</Link></li>
            <li><Link href="/security">{t('security')}</Link></li>
            <li><Link href="/subprocessors">{t('subprocessors')}</Link></li>
          </ul>
        </div>
      </div>

      <ZeroRule className="footer-rule" />
      <div className="footer-bottom">
        {/* El año sale del render, no del texto: "© 2026" seguía ahí el 1 de enero de 2027. */}
        <span data-testid="footer-copyright">{t('copyright', { year: new Date().getUTCFullYear() })}</span>
        <span className="footer-oss">
          <Icon name="code" size={14} />
          <a href={`${GITHUB_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
            {t('oss')}
          </a>
        </span>
        <LocaleSwitcher locale={locale} />
      </div>
      {/* Dogfood de Analytics: solo con ZS_ANALYTICS_SITE_KEY (apagado por defecto). El footer solo va en el sitio. */}
      {SITE_ANALYTICS_KEY && (
        <>
          <script src="/zs.js" defer />
          <script dangerouslySetInnerHTML={{ __html: `window.zs=window.zs||[];zs.push(['init',${JSON.stringify(SITE_ANALYTICS_KEY)}]);` }} />
        </>
      )}
    </footer>
  );
}
