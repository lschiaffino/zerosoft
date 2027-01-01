import { expect, test } from '@playwright/test';

/**
 * SEO del sitio público: cada página con título propio, canonical a sí misma,
 * hreflang de los tres idiomas con x-default, og:image PNG, JSON-LD válido y
 * sin scroll horizontal a 390 px. Más sitemap, robots, llms.txt, feeds e
 * imágenes OG.
 */

const PATHS = [
  '',
  '/products',
  '/products/crm',
  '/products/link',
  '/compare',
  '/compare/zerosoft-vs-hubspot',
  '/compare/notion-alternative',
  '/compare/metabase-alternative',
  '/compare/zerosoft-vs-excalidraw-plus',
  '/software',
  '/software/crm',
  '/tools',
  '/tools/business-name-generator',
  '/blog',
  '/blog/migrar-de-linear-a-track',
  '/blog/zerosoft-crm-vs-hubspot',
  '/blog/author/zerosoft',
  '/changelog',
  '/docs',
  '/download',
  '/videos',
  '/terms',
  '/privacy',
  '/security',
];

const LOCALES = ['en', 'es', 'pt'] as const;

test.describe.configure({ mode: 'serial' });

test('títulos únicos, canonical y hreflang en cada página pública', async ({ page }) => {
  test.setTimeout(600_000);
  for (const locale of LOCALES) {
    // Únicos por idioma: entre idiomas los une hreflang.
    const titles = new Map<string, string>();
    for (const path of PATHS) {
      const url = `/${locale}${path}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(res?.status(), url).toBe(200);

      const title = await page.title();
      expect(title.length, `${url} título`).toBeGreaterThan(5);
      expect(titles.get(title), `${url} repite el título de ${titles.get(title)}`).toBeUndefined();
      titles.set(title, url);

      const desc = await page.locator('meta[name="description"]').getAttribute('content');
      expect(desc?.length ?? 0, `${url} description`).toBeGreaterThan(40);

      const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
      expect(new URL(canonical!).pathname, `${url} canonical`).toBe(url);

      const langs = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((els) =>
        els.map((e) => [e.getAttribute('hreflang'), new URL(e.getAttribute('href')!).pathname]),
      );
      const map = Object.fromEntries(langs);
      expect(map['x-default'], `${url} x-default`).toBeTruthy();
      expect(map[locale], `${url} hreflang propio`).toBe(url);

      const og = await page.locator('meta[property="og:image"]').first().getAttribute('content');
      expect(og, `${url} og:image`).toMatch(/\/api\/og\//);

      const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
      for (const block of ld) expect(() => JSON.parse(block), `${url} JSON-LD`).not.toThrow();
      expect(await page.locator('h1').count(), `${url} un h1`).toBe(1);
    }
  }
});

test('JSON-LD con los tipos que leen buscadores e IAs', async ({ page }) => {
  const expected: Record<string, string[]> = {
    '/en': ['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage'],
    '/en/products': ['BreadcrumbList', 'CollectionPage'],
    '/en/compare': ['BreadcrumbList', 'ItemList'],
    '/en/compare/hubspot-alternative': ['BreadcrumbList', 'SoftwareApplication', 'FAQPage'],
  };
  for (const [url, types] of Object.entries(expected)) {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const nodes = blocks.flatMap((b) => {
      const data = JSON.parse(b);
      return (data['@graph'] ?? [data]) as { '@type': string; mainEntity?: { '@type': string; itemListElement?: unknown[] } }[];
    });
    const found = nodes.map((n) => n['@type']);
    for (const t of types) expect(found, `${url} ${t}`).toContain(t);
    if (url === '/en/products') {
      const list = nodes.find((n) => n['@type'] === 'CollectionPage')?.mainEntity;
      expect(list?.['@type']).toBe('ItemList');
      expect(list?.itemListElement?.length ?? 0).toBeGreaterThan(10);
    }
  }
});

test('sin scroll horizontal a 390 px (claro y oscuro)', async ({ browser }) => {
  test.setTimeout(600_000);
  for (const scheme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const page = await ctx.newPage();
    for (const path of PATHS) {
      const url = `/es${path}`;
      await page.goto(url, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${url} (${scheme})`).toBeLessThanOrEqual(0);
    }
    await ctx.close();
  }
});

test('una herramienta con guía la muestra como pasos con su propio h3, en los tres idiomas', async ({ page }) => {
  const guides = [
    { slug: 'business-name-generator', steps: 5 },
    { slug: 'website-grader', steps: 6 },
  ];
  for (const { slug, steps } of guides) {
    for (const locale of LOCALES) {
      await page.goto(`/${locale}/tools/${slug}`, { waitUntil: 'domcontentloaded' });
      const guide = page.getByTestId('tool-guide');
      await expect(guide.getByRole('heading', { level: 2 })).toHaveCount(1);
      await expect(guide.getByRole('listitem')).toHaveCount(steps);
      await expect(guide.getByRole('heading', { level: 3 })).toHaveCount(steps);
    }
  }
  // Una herramienta sin guía no muestra la sección vacía.
  await page.goto('/en/tools/qr-code-generator', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('tool-guide')).toHaveCount(0);
});

test('el footer enlaza las herramientas más buscadas y el índice, en el idioma de la página', async ({ page }) => {
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/blog`, { waitUntil: 'domcontentloaded' });
    const hrefs = await page
      .getByTestId('footer-tools')
      .locator('a')
      .evaluateAll((els) => els.map((e) => new URL((e as HTMLAnchorElement).href).pathname));
    expect(hrefs).toEqual([
      `/${locale}/tools/website-grader`,
      `/${locale}/tools/business-name-generator`,
      `/${locale}/tools/privacy-policy-generator`,
      `/${locale}/tools/utm-builder`,
      `/${locale}/tools`,
    ]);
  }
  await page.goto('/es', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('footer-tools').getByRole('link', { name: 'Analizador de sitios web' })).toBeVisible();
});

test('los temas del índice son indexables y están en el sitemap', async ({ page, request }) => {
  await page.goto('/es/blog', { waitUntil: 'domcontentloaded' });
  const href = await page.locator('.blog-tags a').first().getAttribute('href');
  await page.goto(href!);
  expect(await page.locator('meta[name="robots"]').count()).toBe(0);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(href!);
});

test('sitemap, robots, llms.txt y feeds', async ({ request }) => {
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  expect(xml).toContain('/es/compare/zerosoft-vs-hubspot');
  expect(xml).toContain('hreflang="x-default"');
  expect(xml).toContain('/pt/blog/migrar-de-calendly-a-cal');

  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap:');
  expect(robots).toMatch(/Disallow: \/api\//);

  const llms = await request.get('/llms.txt');
  expect(llms.status()).toBe(200);
  expect(llms.headers()['content-type']).toContain('text/markdown');
  expect(await llms.text()).toMatch(/^# zerosoft\n\n> /);
  expect((await request.get('/llms-full.txt')).status()).toBe(200);

  const rss = await request.get('/es/blog/rss.xml');
  expect(rss.status()).toBe(200);
  expect(await rss.text()).toContain('<rss version="2.0"');
  const atom = await request.get('/en/blog/atom.xml');
  expect(await atom.text()).toContain('<feed xmlns="http://www.w3.org/2005/Atom"');
});

test('imágenes OG en PNG por página', async ({ request }) => {
  for (const path of [
    '/api/og/home',
    '/api/og/product/crm/es',
    '/api/og/blog/es/migrar-de-linear-a-track',
    '/api/og/blog/zerosoft-crm-vs-hubspot',
    '/api/og/compare/pt/zerosoft-vs-notion',
    '/api/og/page/en/blog',
    '/api/og/tool/hub/es',
    '/api/og/changelog/en',
    '/api/og/home/pt',
    '/api/og/page/es/docs',
    '/api/og/page/en/security',
    '/api/og/feedback-board/es/roadmap',
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toBe('image/png');
    // Ancho 1200×630 (encabezado del PNG).
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], path).toEqual([1200, 630]);
  }
  expect((await request.get('/api/og/compare/en/zerosoft-vs-nadie')).status()).toBe(404);
  expect((await request.get('/api/og/rec/no-existe')).status()).toBe(404);
  expect((await request.get('/api/og/job/no-existe/x')).status()).toBe(404);

  // La página apunta a su tarjeta versionada (inmutable) y a la cuadrada.
  const html = await (await request.get('/es/products/crm')).text();
  const urls = [...html.matchAll(/property="og:image" content="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  expect(urls).toHaveLength(2);
  expect(urls[0]).toMatch(/\/api\/og\/product\/crm\/es\?v=[0-9a-z]+$/);
  expect(urls[1]).toMatch(/&f=sq$/);
  expect(html).toContain('property="og:image:width" content="1200"');
  expect(html).toContain('property="og:image:alt"');
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  const wide = await request.get(new URL(urls[0]).pathname + new URL(urls[0]).search);
  expect(wide.headers()['cache-control']).toContain('immutable');
  const square = await (await request.get(new URL(urls[1]).pathname + new URL(urls[1]).search)).body();
  expect([square.readUInt32BE(16), square.readUInt32BE(20)]).toEqual([1200, 1200]);
});

test('el índice del blog no trae las tapas dentro del HTML', async ({ page, request }) => {
  const html = await (await request.get('/en/blog')).text();
  expect(html.length).toBeLessThan(1_000_000);
  const cover = await request.get('/api/og/cover/migrar-de-linear-a-track');
  expect(cover.headers()['content-type']).toContain('image/svg+xml');
  expect((await request.get('/api/og/cover/no-existe')).status()).toBe(404);
  await page.goto('/es/blog/migrar-de-linear-a-track');
  const size = await page.locator('.blog-post-cover img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return img.naturalWidth;
  });
  expect(size).toBeGreaterThan(0);
});

test('en /compare los dos links quedan dentro de la fila de su app', async ({ page }) => {
  await page.goto('/es/compare');
  for (const row of await page.locator('.cmp-index tbody tr').all()) {
    const box = (await row.boundingBox())!;
    const links = (await row.locator('.cmp-links').boundingBox())!;
    expect(links.y + links.height).toBeLessThanOrEqual(box.y + box.height + 1);
  }
});

test('un tag que no existe en ese idioma lleva al blog; uno que no existe en ninguno da 404', async ({ page }) => {
  await page.goto('/es/blog/tag/migration');
  await expect(page).toHaveURL(/\/es\/blog$/);
  const res = await page.goto('/es/blog/tag/no-existe-en-ninguno');
  expect(res?.status()).toBe(404);
});

test('el blog y el home no se mueven al cargar (CLS menor a 0,1 a 390 px)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  for (const path of ['/en/blog', '/en']) {
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__cls += e.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls, path).toBeLessThan(0.1);
    await page.close();
  }
  await ctx.close();
});

test('/compare/<competidor>-alternative lista las otras alternativas del directorio, sin el competidor', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto('/en/compare/metabase-alternative');
  await expect(page).toHaveTitle(/^Metabase alternatives: open-source zerosoft Analytics and \d+ more$/);
  const section = page.getByTestId('compare-alternatives');
  await expect(section.getByRole('heading', { level: 2 })).toHaveText('Other Metabase alternatives');
  await expect(section.getByTestId('compare-alternative').filter({ hasText: 'Apache Superset' })).toHaveCount(1);
  await expect(section.getByTestId('compare-alternative').filter({ hasText: /^Metabase/ })).toHaveCount(0);
  await expect(section.getByRole('link', { name: /Full directory/ })).toHaveAttribute('href', '/en/software/business-intelligence');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.goto('/es/compare/metabase-alternative');
  await expect(page).toHaveTitle(/^Alternativas a Metabase: zerosoft Analytics open source y \d+ más$/);
  await expect(page.getByTestId('compare-alternatives')).toContainText('herramientas de business intelligence');
  await ctx.close();
});

test('una comparación que no existe da 404', async ({ page }) => {
  const res = await page.goto('/en/compare/zerosoft-vs-nadie');
  expect(res?.status()).toBe(404);
});

test('una raíz con punto no es un idioma: 404, y los feeds de la raíz llevan al feed real', async ({ request }) => {
  for (const path of ['/wp-login.php', '/foo.bar', '/.env']) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(404);
    expect(await res.text(), path).not.toContain(`lang="${path.slice(1)}"`);
  }
  for (const path of ['/rss.xml', '/feed.xml']) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(308);
    expect(res.headers().location, path).toBe('/en/blog/rss.xml');
  }
});

test('índices con datos estructurados y descripciones que entran en el buscador', async ({ page }) => {
  for (const url of ['/en', '/en/products', '/es/products', '/pt/products', '/en/changelog', '/en/docs', '/en/tools']) {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const desc = await page.locator('meta[name="description"]').getAttribute('content');
    expect(desc?.length ?? 0, `${url} description`).toBeLessThanOrEqual(160);
    if (url !== '/en' && url !== '/en/tools') expect(await page.locator('script[type="application/ld+json"]').count(), url).toBeGreaterThan(0);
  }
});

test('el changelog va en páginas: la 2 es canónica de sí misma y una de más da 404', async ({ page, request }) => {
  await page.goto('/es/changelog', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cl-entry')).toHaveCount(40);
  const older = page.locator('.cl-pager a[rel="next"]');
  await expect(older).toHaveAttribute('href', '/es/changelog?page=2');
  await expect(page.locator('.cl-pager a[rel="prev"]')).toHaveCount(0);

  await page.goto('/es/changelog?page=2', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/es\/changelog\?page=2$/);
  await expect(page.locator('link[rel="alternate"][hreflang="pt"]')).toHaveAttribute('href', /\/pt\/changelog\?page=2$/);
  await expect(page).toHaveTitle(/página 2/);
  await expect(page.locator('.cl-pager a[rel="prev"]')).toHaveAttribute('href', '/es/changelog');
  expect(await page.locator('h1').count()).toBe(1);

  for (const bad of ['/es/changelog?page=9999', '/es/changelog?page=abc']) {
    expect((await request.get(bad)).status(), bad).toBe(404);
  }
  const first = await request.get('/en/changelog');
  expect((await first.text()).length, 'HTML de /en/changelog').toBeLessThan(1_000_000);
});

test('/feed sigue siendo de los links cortos: un link con ese slug resuelve', async ({ request }) => {
  const made = await request.post('/api/links', { data: { url: 'https://example.com/feed-target', slug: 'feed' } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = (await made.json()) as { id: string };
  const res = await request.get('/feed', { maxRedirects: 0 });
  expect(res.status()).toBeGreaterThanOrEqual(301);
  expect(res.status()).toBeLessThan(400);
  expect(res.headers().location).toContain('example.com/feed-target');
  await request.delete(`/api/links/${id}`);
});

test('/favicon.ico existe', async ({ request }) => {
  const res = await request.get('/favicon.ico');
  expect(res.status()).toBe(200);
});

