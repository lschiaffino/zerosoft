import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * Pestañas de ajustes arriba (components/ui/SettingsTabs con layout "top": Track,
 * Docs y las apps que usan ProductSettingsShell). En el teléfono (390, tacto) van
 * en una sola fila que scrollea en su propia caja: cada etiqueta entera dentro de
 * su pestaña y a la derecha de la anterior (antes se encogían a 40 px y los textos
 * se pisaban), la activa a la vista, 40 px de alto como mínimo, foco visible con
 * el teclado (la pestaña enfocada entra entera en la fila) y la página sin scroll
 * lateral. A 1280 lo mismo. En los cinco aspectos, claro y oscuro a 390
 * (alternados a 1280), con capturas.
 *
 * El borde de la fila del lado donde hay más pestañas se esfuma (styles/app-shared.css:
 * una máscara que prenden --tabs-more-left/right, atadas al scroll de la fila) en los
 * cinco aspectos, Líquido incluido, y nada si la fila entra. Lo mismo la nav de ajustes
 * de costado (Lines) cuando en el teléfono pasa a fila. Si la activa ya se ve entera, la
 * fila no se mueve: la primera pestaña queda entera en reposo, con cualquier letra. La
 * enfocada con el teclado queda fuera del borde esfumado (lib/tab-row.ts).
 *
 * Las otras filas .ui-tabs que tenían su propio arreglo para lo mismo (Shop, Inbox,
 * la analítica de Lines) se ven igual: pestañas que no se encogen ni crecen.
 */

const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// E2E_LOOKS=liquid,retro corre solo esos aspectos (en una máquina chica, de a uno con next dev). CI corre los cinco.
const LOOKS = ALL_LOOKS.filter((l) => !process.env.E2E_LOOKS || process.env.E2E_LOOKS.split(',').includes(l));
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
/** Ancho del borde que se esfuma (styles/app-shared.css). */
const SHADE = 32;
const PAGES = [
  // Once pestañas: no entran a 390 y la activa queda en el medio.
  { name: 'track', url: '/en/app/track/settings?tab=notifications', rest: false },
  // La última de cinco activa: la fila corre hasta el final.
  { name: 'docs', url: '/en/app/docs/settings?tab=audit', rest: false },
  // La cuarta de cinco: a 390 ya se ve, la fila queda al principio con "General" entera.
  { name: 'docs-rest', url: '/en/app/docs/settings?tab=integrations', rest: true },
  // Nav de ajustes de costado (layout "side"): en el teléfono pasa a una fila que scrollea. A 1280 es una columna.
  { name: 'lines-side', url: '/en/app/lines/settings?tab=audit', rest: false, phoneOnly: true },
];

type Look = (typeof ALL_LOOKS)[number];
type Combo = { look: Look; theme: 'light' | 'dark'; width: 390 | 1280 };

async function measure(row: Locator) {
  return row.evaluate((nav) => {
    const n = nav.getBoundingClientRect();
    const s = getComputedStyle(nav);
    const range = document.createRange();
    const tabs = [...nav.querySelectorAll<HTMLElement>(':scope > a, :scope > button, :scope > [role="tab"]')].map((tab, i) => {
      const box = tab.getBoundingClientRect();
      const ts = getComputedStyle(tab);
      // La caja del texto, aunque se salga de la pestaña (con overflow visible no la recorta nadie).
      range.selectNodeContents(tab);
      const text = range.getBoundingClientRect();
      return {
        i,
        left: box.left,
        right: box.right,
        top: box.top,
        height: box.height,
        textLeft: text.left,
        textRight: text.right,
        flex: `${ts.flexGrow} ${ts.flexShrink} ${ts.flexBasis}`,
        active:
          tab.getAttribute('aria-current') === 'page' ||
          tab.getAttribute('aria-selected') === 'true' ||
          tab.classList.contains('is-active') ||
          tab.classList.contains('active'),
        focused: tab === document.activeElement,
      };
    });
    const doc = document.documentElement;
    return {
      nav: {
        left: n.left,
        right: n.right,
        top: n.top,
        height: n.height,
        overflowX: s.overflowX,
        scrolls: nav.scrollWidth > nav.clientWidth + 1,
        moreLeft: nav.scrollWidth > nav.clientWidth + 1 && nav.scrollLeft > 1,
        moreRight: nav.scrollWidth > nav.clientWidth + 1 && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1,
        scrollLeft: nav.scrollLeft,
        room: nav.scrollWidth - nav.clientWidth - nav.scrollLeft,
        clientWidth: nav.clientWidth,
        // Lo que esfuma cada borde (0 nada, 1 entero), la máscara que lo pinta y los degradés del fondo (ninguno).
        shadeLeft: parseFloat(s.getPropertyValue('--tabs-more-left')) || 0,
        shadeRight: parseFloat(s.getPropertyValue('--tabs-more-right')) || 0,
        mask: s.getPropertyValue('mask-image') || s.getPropertyValue('-webkit-mask-image'),
        layers: s.backgroundImage.split('linear-gradient').length - 1,
        attrLeft: nav.hasAttribute('data-more-left'),
        attrRight: nav.hasAttribute('data-more-right'),
      },
      tabs,
      // Dónde termina la activa con la fila al principio (para saber si ya se veía sin correrla).
      activeEndAtStart: (() => {
        const a = tabs.find((t) => t.active);
        return a ? a.right - n.left - nav.clientLeft + nav.scrollLeft : 0;
      })(),
      pageOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth,
    };
  });
}

type Measured = Awaited<ReturnType<typeof measure>>;

function activeInView(m: Measured) {
  const a = m.tabs.find((t) => t.active);
  return Boolean(a && a.left >= m.nav.left - 1 && a.right <= m.nav.right + 1);
}

/** El borde del lado donde hay más pestañas se esfuma, y ninguno del otro (ni si la fila entra). */
function shadeProblems(m: Measured, marked: boolean): string[] {
  const out: string[] = [];
  const { nav } = m;
  if (!nav.mask.includes('linear-gradient')) out.push(`the strip has no edge fade mask (${nav.mask || 'none'})`);
  if (nav.layers !== 0) out.push(`the strip paints ${nav.layers} background gradients (a flat cover or a band), expected none`);
  if (nav.moreLeft && nav.shadeLeft <= 0) out.push('more tabs on the left but no fade there');
  if (nav.moreRight && nav.shadeRight <= 0) out.push('more tabs on the right but no fade there');
  if (nav.scrollLeft >= 16 && nav.shadeLeft < 0.99) out.push(`left fade only at ${nav.shadeLeft}`);
  if (nav.scrolls && nav.room >= 16 && nav.shadeRight < 0.99) out.push(`right fade only at ${nav.shadeRight}`);
  if (!nav.moreLeft && nav.shadeLeft > 0.07) out.push(`a fade on the left with nothing more there (${nav.shadeLeft})`);
  if (!nav.moreRight && nav.shadeRight > 0.07) out.push(`a fade on the right with nothing more there (${nav.shadeRight})`);
  // SettingsTabs marca lo mismo en data-more-left/right.
  if (marked && (nav.attrLeft !== nav.moreLeft || nav.attrRight !== nav.moreRight)) out.push('data-more-left/right disagree with the scroll position');
  return out;
}

/**
 * La activa ya se veía entera con la fila al principio: la fila no tiene que moverse (lib/tab-row.ts, `center`).
 * Depende de la letra (Retro usa la del sistema, más ancha en Linux), así que se mide en vez de suponerlo.
 */
function fitsAtStart(m: Measured) {
  return !m.nav.scrolls || m.activeEndAtStart <= m.nav.clientWidth + 0.5;
}

/** La pestaña no queda debajo del borde esfumado de un lado que sigue. */
function clearOfShade(m: Measured, t: Measured['tabs'][number]) {
  return !(m.nav.moreLeft && t.left < m.nav.left + SHADE - 1) && !(m.nav.moreRight && t.right > m.nav.right - SHADE + 1);
}

function problems(m: Measured, opts: { rest: boolean; marked: boolean; tall?: boolean }): string[] {
  const out: string[] = [];
  if (m.pageOverflow > 1) out.push(`the page scrolls sideways by ${Math.round(m.pageOverflow)}px`);
  if (!['auto', 'scroll'].includes(m.nav.overflowX)) out.push(`the strip does not scroll on its own (overflow-x ${m.nav.overflowX})`);
  const active = m.tabs.find((t) => t.active);
  if (!active) out.push('no active tab');
  else if (!activeInView(m)) out.push('the active tab is outside the strip');
  // Si la fila se movió para mostrarla, la activa queda lejos del borde esfumado (centrada, o al final, donde no se esfuma).
  else if (!opts.rest && !clearOfShade(m, active)) out.push('the active tab sits under the edge fade');
  m.tabs.forEach((t, k) => {
    if (opts.tall !== false && t.height < 39.5) out.push(`tab ${t.i} is ${Math.round(t.height)}px tall`);
    if (t.textLeft < t.left - 1 || t.textRight > t.right + 1) out.push(`tab ${t.i}: its label spills out of the tab`);
    if (Math.abs(t.top - m.tabs[0].top) > 1) out.push(`tab ${t.i} wraps to another row`);
    const prev = m.tabs[k - 1];
    if (prev && (t.left < prev.right - 0.5 || t.textLeft < prev.textRight - 0.5)) out.push(`tab ${t.i} overlaps tab ${prev.i}`);
  });
  // En reposo (la activa ya se veía): la fila no se movió y la primera pestaña está entera en la caja.
  if (opts.rest) {
    const first = m.tabs[0];
    if (m.nav.scrollLeft > 1) out.push(`the strip moved at rest (scrollLeft ${Math.round(m.nav.scrollLeft)})`);
    if (first && (first.left < m.nav.left - 1 || first.right > m.nav.right + 1)) out.push('the first tab is cut at the strip edge at rest');
  }
  out.push(...shadeProblems(m, opts.marked));
  return out;
}

/** El aspecto se guarda en la cuenta del demo. Con next dev el servidor a veces se reinicia por memoria: se reintenta. */
async function setLook(request: APIRequestContext, look: Look) {
  await expect(async () => {
    const res = await request.put('/api/profile/look', { data: { look } });
    expect(res.ok(), await res.text()).toBe(true);
  }).toPass({ timeout: 180_000 });
}

async function openCombo(browser: Browser, baseURL: string, { theme, width }: Combo) {
  const phone = width === 390;
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 860 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

const allCombos = (): Combo[] => [
  ...LOOKS.flatMap((look) => (['light', 'dark'] as const).map((theme) => ({ look, theme, width: 390 as const }))),
  ...LOOKS.map((look) => ({ look, theme: ALL_LOOKS.indexOf(look) % 2 ? ('dark' as const) : ('light' as const), width: 1280 as const })),
];

/** Con next dev la primera carga compila la ruta: se reintenta hasta que la fila está. */
async function open(page: Page, url: string, ready: Locator) {
  await expect(async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(ready).toBeVisible({ timeout: 30_000 });
  }).toPass({ timeout: 240_000 });
}

const nextFrame = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** Captura de la fila con un poco de aire, de lado a lado de la pantalla. */
async function shotStrip(page: Page, row: Locator, file: string) {
  if (!SHOTS) return;
  const box = await row.boundingBox();
  const vw = page.viewportSize()!.width;
  if (box) await page.screenshot({ path: `${SHOTS}/${file}.png`, clip: { x: 0, y: Math.max(0, box.y - 12), width: vw, height: box.height + 24 } });
}

test('Ajustes: las pestañas de arriba no se pisan a 390 (tacto) ni a 1280, en los cinco aspectos, con el borde que sigue esfumado', async ({ browser, request, baseURL }) => {
  test.setTimeout(1_200_000);
  const found: string[] = [];
  try {
    for (const combo of allCombos()) {
      await setLook(request, combo.look);
      const ctx = await openCombo(browser, baseURL!, combo);
      const page = await ctx.newPage();
      try {
        for (const p of PAGES) {
          if ('phoneOnly' in p && combo.width !== 390) continue;
          const where = `${p.name} ${combo.width} ${combo.look} ${combo.theme}`;
          const row = page.getByTestId('settings-tabs');
          await open(page, p.url, row);
          await expect(page.locator('html')).toHaveAttribute('data-look', combo.look);
          if (combo.width === 390) expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
          await settle(page);
          // La activa se corre a la vista después de hidratar.
          await expect.poll(async () => activeInView(await measure(row)), { timeout: 10_000 }).toBe(true).catch(() => {});
          await nextFrame(page);
          const m = await measure(row);
          // En reposo: si la activa ya se veía (o la fila entra), la fila no se movió y la primera está entera.
          const rest = fitsAtStart(m);
          // Docs en Integraciones a 390: la activa ya se ve entera con la fila al principio, en los cinco aspectos.
          if (p.rest && !rest) found.push(`${where}: the active tab should already be whole at the start`);
          found.push(...problems(m, { rest, marked: true, tall: combo.width === 390 }).map((x) => `${where}: ${x}`));
          if (combo.width === 390) {
            // Ninguna de estas filas entra a 390: la prueba mira una fila que scrollea en su caja, con el borde esfumado.
            expect(m.nav.scrolls, where).toBe(true);
            if (SHOTS) {
              await page.screenshot({ path: `${SHOTS}/settings-tabs-${p.name}-390-${combo.look}-${combo.theme}.png` });
              await shotStrip(page, row, `strip-settings-${p.name}-390-${combo.look}-${combo.theme}`);
            }
          } else if (p.name !== 'track') {
            // Las cinco de Docs entran a 1280: nada esfumado.
            expect(m.nav.scrolls, where).toBe(false);
          }
          if (p.rest) continue;

          // Teclado: de la activa a la vecina con Tab (o Shift+Tab si es la última); el foco se ve y la pestaña
          // queda a la vista, fuera del borde esfumado.
          const tabs = row.locator('a');
          const activeIndex = m.tabs.findIndex((t) => t.active);
          const last = activeIndex === m.tabs.length - 1;
          const next = tabs.nth(last ? activeIndex - 1 : activeIndex + 1);
          if (activeIndex >= 0 && m.tabs.length > 1) {
            await tabs.nth(activeIndex).focus();
            await page.keyboard.press(last ? 'Shift+Tab' : 'Tab');
            await expect(next).toBeFocused();
            await nextFrame(page);
            const ring = await next.evaluate((el) => {
              const s = getComputedStyle(el);
              return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
            });
            if (ring.style === 'none' || ring.width < 1) found.push(`${where}: no visible focus ring`);
            const after = await measure(row);
            const focused = after.tabs.find((t) => t.focused);
            if (!focused || focused.left < after.nav.left - 1 || focused.right > after.nav.right + 1) found.push(`${where}: the focused tab is outside the strip`);
            else if (!clearOfShade(after, focused)) found.push(`${where}: the focused tab sits under the edge fade`);
            found.push(...shadeProblems(after, true).map((x) => `${where} (after Tab): ${x}`));
            if (SHOTS && combo.width === 390) await row.screenshot({ path: `${SHOTS}/settings-tabs-${p.name}-390-${combo.look}-${combo.theme}-focus.png` });
          }
        }
      } finally {
        await ctx.close();
      }
    }
  } finally {
    // El usuario demo es compartido: vuelve al aspecto por defecto.
    await setLook(request, 'current');
  }
  expect(found).toEqual([]);
});

/**
 * Filas .ui-tabs que tenían `flex: none` / `flex-shrink: 0` propio para lo mismo (styles/shop.css, inbox.css,
 * analytics-kit.css). Con la regla de .ui-tab alcanza: cada pestaña sigue en `0 0 auto`, nada se pisa, la
 * máscara esfuma el lado donde hay más. Inbox: a 390 la fila se reemplaza por una lista desplegable.
 */
const ROWS = [
  { name: 'shop', url: '/en/app/shop/orders', row: '.shop-filter', phone: true },
  { name: 'inbox', url: '/en/app/inbox', row: 'nav.ib-tabs', phone: false },
  { name: 'analytics', url: '/en/app/lines/analytics', row: '.la .ui-tabs', phone: true },
];

test('Shop, Inbox y la analítica de Lines: las filas de pestañas quedan igual sin su arreglo propio, en los cinco aspectos', async ({ browser, request, baseURL }) => {
  test.setTimeout(1_200_000);
  // La tienda del demo existe desde el primer pedido a la API (si no, Shop muestra cómo empezar).
  await expect(async () => expect((await request.get('/api/shop/store')).ok()).toBe(true)).toPass({ timeout: 180_000 });
  const found: string[] = [];
  try {
    for (const combo of allCombos()) {
      await setLook(request, combo.look);
      const ctx = await openCombo(browser, baseURL!, combo);
      const page = await ctx.newPage();
      try {
        for (const r of ROWS) {
          const where = `${r.name} ${combo.width} ${combo.look} ${combo.theme}`;
          const row = page.locator(r.row).first();
          if (combo.width === 390 && !r.phone) {
            // En el teléfono el Inbox muestra la lista desplegable en lugar de la fila.
            await open(page, r.url, page.locator('.ib-mobile-views select'));
            await expect(page.locator(r.row)).toBeHidden();
            continue;
          }
          await open(page, r.url, row);
          await expect(page.locator('html')).toHaveAttribute('data-look', combo.look);
          await settle(page);
          await nextFrame(page);
          const m = await measure(row);
          for (const t of m.tabs) if (t.flex !== '0 0 auto') found.push(`${where}: tab ${t.i} has flex ${t.flex}`);
          // La activa que ya se ve no mueve la fila: en reposo, la primera pestaña está entera.
          // Lines (SettingsTabs) e Inbox (useScrollEdges) marcan también data-more-left/right. Con mouse, las
          // pestañas de filtro del Inbox son chips de 28px (el mínimo de 40px es para el dedo).
          found.push(...problems(m, { rest: fitsAtStart(m), marked: r.name !== 'shop', tall: combo.width === 390 }).map((x) => `${where}: ${x}`));
          if (combo.width === 390) await shotStrip(page, row, `strip-${r.name}-390-${combo.look}-${combo.theme}`);
          else await shotStrip(page, row, `strip-${r.name}-1280-${combo.look}-${combo.theme}`);
        }
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await setLook(request, 'current');
  }
  expect(found).toEqual([]);
});
