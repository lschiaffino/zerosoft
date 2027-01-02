import { expect, test } from '@playwright/test';

/**
 * Sitio público: el primer viewport (el cero de ceros), el índice de
 * secciones de cada producto,
 * los precios con costo y precio, y las páginas de lectura sin errores de JS.
 */

const PAGES = [
  '/es/products/link',
  '/en/products/notes',
  '/pt/products/crm',
  '/es/tools',
  '/es/changelog',
  '/es/status',
  '/es/terms',
  '/es/feedback-board',
  '/es/feedback-board/roadmap',
];

for (const path of PAGES) {
  test(`sitio sin errores: ${path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !/favicon|Failed to load resource/i.test(msg.text())) errors.push(msg.text());
    });
    const res = await page.goto(path, { waitUntil: 'networkidle' });
    expect(res?.status(), path).toBeLessThan(400);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('el home abre con el cero de ceros, sin plano de red', async ({ page }) => {
  await page.goto('/es', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-brand', 'default');
  await expect(page.locator('.lp-hero .hero-field')).toBeVisible();
  await expect(page.locator('.lp-hero .net')).toHaveCount(0);
  await expect(page.locator('.site-header .brand')).toContainText('zerosoft.ai');
});

test('la tabla de precios muestra costo y precio (× 3)', async ({ page }) => {
  await page.goto('/es', { waitUntil: 'networkidle' });
  const table = page.locator('#precios .pricing-table');
  await expect(table).toBeVisible();
  const clicks = table.locator('tbody tr').first();
  await expect(clicks.locator('td').nth(2)).toHaveText(/0,83/);
  await expect(clicks.locator('td').nth(3)).toHaveText(/2,50/);
});

test('el índice de secciones del producto sigue la lectura', async ({ page }) => {
  await page.goto('/es/products/link', { waitUntil: 'networkidle' });
  const nav = page.getByRole('navigation', { name: 'Secciones de Link' });
  await expect(nav).toBeVisible();
  const stops = nav.locator('a.pline-link');
  await expect(stops.first()).toHaveAttribute('href', '#vista');
  await nav.getByRole('link', { name: 'Preguntas' }).click();
  await expect(page).toHaveURL(/#faq$/);
  await expect(nav.getByRole('link', { name: 'Preguntas' })).toHaveAttribute('aria-current', 'location');
});

test('el menú de productos no se cierra con el clic que sigue al hover, y Esc devuelve el foco', async ({ page }) => {
  await page.goto('/es', { waitUntil: 'networkidle' });
  const trigger = page.locator('.site-header .hd-trigger');
  await trigger.hover();
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#hd-mega')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('el header marca la sección actual', async ({ page }) => {
  await page.goto('/es/changelog', { waitUntil: 'networkidle' });
  await expect(page.locator('.site-header .hd-nav').getByRole('link', { name: 'Changelog' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('desde la landing de un producto, el botón del header abre esa app', async ({ page }) => {
  await page.goto('/es/products/crm');
  await expect(page.locator('.hd-right a.btn-chrome')).toHaveAttribute('href', '/es/app/crm');
  await page.goto('/es/products/docs');
  await expect(page.locator('.hd-right a.btn-chrome')).toHaveAttribute('href', '/es/app/docs');
  await page.goto('/es/blog');
  await expect(page.locator('.hd-right a.btn-chrome')).toHaveAttribute('href', '/es/app/start');
});

test('figuras de ceros: decorativas, se mueven y con movimiento reducido quedan quietas', async ({ page, browser }) => {
  await page.goto('/es/products/cal');
  const art = page.locator('.hero-field .zero-art');
  await expect(art).toHaveAttribute('aria-hidden', 'true');
  await expect(art.locator('a, button, [tabindex]')).toHaveCount(0);
  const pre = art.locator('pre');
  const first = await pre.textContent();
  expect(first?.trim().length).toBeGreaterThan(100);
  await expect.poll(() => pre.textContent(), { timeout: 15_000 }).not.toBe(first);

  const ctx = await browser.newContext({ reducedMotion: 'reduce', baseURL: test.info().project.use.baseURL });
  const still = await ctx.newPage();
  await still.goto('/es/products/cal');
  const stillPre = still.locator('.hero-field .zero-art pre');
  const before = await stillPre.textContent();
  await still.waitForTimeout(2500);
  expect(await stillPre.textContent()).toBe(before);
  await ctx.close();
});

test('la figura que se arrastra no bloquea el scroll en el teléfono', async ({ page }) => {
  for (const url of ['/es', '/es/products/link']) {
    await page.goto(url);
    await expect(page.locator('.hero-field .zero-art.is-draggable')).toHaveCSS('touch-action', 'pan-y');
  }
});

test('en el teléfono, Empezá gratis del header mide lo mismo que el menú (40px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/es');
  const cta = page.locator('.hd-right .btn-sm:visible').first();
  const burger = page.locator('.nav-burger');
  await expect(burger).toBeVisible();
  const [c, b] = [await cta.boundingBox(), await burger.boundingBox()];
  expect(c!.height).toBeGreaterThanOrEqual(40);
  expect(Math.round(c!.height)).toBe(Math.round(b!.height));
});

test('los ceros de las apps se leen sobre el pie en tinta, en claro y en oscuro', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/es');
    // Contraste WCAG de cada cero contra el fondo del pie, leyendo los colores ya resueltos con un canvas.
    const worst = await page.evaluate(() => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 1;
      const cx = cv.getContext('2d', { willReadFrequently: true })!;
      const rgb = (c: string) => {
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = c;
        cx.fillRect(0, 0, 1, 1);
        return Array.from(cx.getImageData(0, 0, 1, 1).data.slice(0, 3));
      };
      const lum = ([r, g, b]: number[]) =>
        [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const bg = lum(rgb(getComputedStyle(document.querySelector('.site-footer')!).backgroundColor));
      const zeros = [...document.querySelectorAll('.site-footer .product-zero')];
      return Math.min(
        ...zeros.map((e) => {
          const fg = lum(rgb(getComputedStyle(e).color));
          return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        }),
      );
    });
    // 3:1 es el mínimo para un gráfico (WCAG 1.4.11); Books y Sign quedaban en 1,9.
    expect(worst, colorScheme).toBeGreaterThanOrEqual(3);
  }
});

test('el pie lleva el año en curso y sus grupos no dejan huecos ni scroll de costado', async ({ page }) => {
  for (const locale of ['es', 'pt', 'en']) {
    for (const width of [1280, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/${locale}/changelog`);
      const footer = page.locator('.site-footer');
      // "© 2026" seguía en el pie el 1 de enero de 2027: el año sale del render.
      await expect(footer.getByTestId('footer-copyright')).toContainText(String(new Date().getUTCFullYear()));
      const m = await page.evaluate(() => {
        const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
        const groups = [...document.querySelectorAll('.footer-group')].map((g) => g.getBoundingClientRect());
        return {
          scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          gh: box('.footer-gh').height,
          groups: groups.map((g) => ({ top: Math.round(g.top), left: Math.round(g.left) })),
        };
      });
      const label = `${locale} ${width}`;
      expect(m.scroll, label).toBeLessThanOrEqual(0);
      // El botón de GitHub en un renglón (en es se partía en tres en la columna de la marca).
      expect(m.gh, label).toBeLessThan(44);
      expect(m.groups, label).toHaveLength(3);
      if (width < 1180) {
        // Angosto: Explorar y Herramientas gratis van lado a lado, no apilados en una columna.
        expect(m.groups[1].top, label).toBe(m.groups[0].top);
        expect(m.groups[1].left, label).toBeGreaterThan(m.groups[0].left);
      } else {
        expect(m.groups[1].left, label).toBe(m.groups[0].left);
      }
    }
  }
});

test('el 404 lleva el cero en el medio y sigue pudiendo volver al inicio', async ({ page }) => {
  await page.goto('/es/esta-pagina-no-existe');
  await expect(page.locator('.nf-art pre')).toBeVisible();
  await expect(page.locator('.nf-hero a.btn-primary')).toBeInViewport();
});

test('la bajada de cada producto no deja una palabra sola en el último renglón', async ({ page }) => {
  // "La alternativa open source a / Periskope": el nombre del competidor quedaba solo abajo.
  const cases = [
    [1280, '/es/products/lines'],
    [1280, '/pt/products/crm'],
    [390, '/es/products/chat'],
    [390, '/pt/products/hiring'],
  ] as const;
  for (const [width, path] of cases) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const lastLineWords = await page.locator('.pd-tagline').evaluate((e) => {
      const tops = new Map<number, number>();
      for (const n of [...e.childNodes].filter((c) => c.nodeType === Node.TEXT_NODE)) {
        for (const m of (n.textContent ?? '').matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index!);
          r.setEnd(n, m.index! + m[0].length);
          const top = Math.round(r.getBoundingClientRect().top);
          tops.set(top, (tops.get(top) ?? 0) + 1);
        }
      }
      const lines = [...tops.entries()].sort((a, b) => a[0] - b[0]);
      return lines.length > 1 ? lines[lines.length - 1][1] : Infinity;
    });
    expect(lastLineWords, `${path} ${width}`).toBeGreaterThan(1);
  }
});
