import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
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
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const PAGES = [
  // Once pestañas: no entran a 390 y la activa queda en el medio.
  { name: 'track', url: '/en/app/track/settings?tab=notifications' },
  // La última de cinco activa.
  { name: 'docs', url: '/en/app/docs/settings?tab=audit' },
];

type Combo = { look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; width: 390 | 1280 };

async function measure(page: Page) {
  return page.getByTestId('settings-tabs').evaluate((nav) => {
    const n = nav.getBoundingClientRect();
    const range = document.createRange();
    const tabs = [...nav.querySelectorAll<HTMLElement>('a')].map((tab, i) => {
      const box = tab.getBoundingClientRect();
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
        active: tab.getAttribute('aria-current') === 'page',
      };
    });
    const doc = document.documentElement;
    return {
      nav: { left: n.left, right: n.right, overflowX: getComputedStyle(nav).overflowX, scrolls: nav.scrollWidth > nav.clientWidth + 1 },
      tabs,
      pageOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth,
    };
  });
}

type Measured = Awaited<ReturnType<typeof measure>>;

function activeInView(m: Measured) {
  const a = m.tabs.find((t) => t.active);
  return Boolean(a && a.left >= m.nav.left - 1 && a.right <= m.nav.right + 1);
}

function problems(m: Measured): string[] {
  const out: string[] = [];
  if (m.pageOverflow > 1) out.push(`the page scrolls sideways by ${Math.round(m.pageOverflow)}px`);
  if (!['auto', 'scroll'].includes(m.nav.overflowX)) out.push(`the strip does not scroll on its own (overflow-x ${m.nav.overflowX})`);
  if (!m.tabs.some((t) => t.active)) out.push('no active tab');
  else if (!activeInView(m)) out.push('the active tab is outside the strip');
  m.tabs.forEach((t, k) => {
    if (t.height < 39.5) out.push(`tab ${t.i} is ${Math.round(t.height)}px tall`);
    if (t.textLeft < t.left - 1 || t.textRight > t.right + 1) out.push(`tab ${t.i}: its label spills out of the tab`);
    if (Math.abs(t.top - m.tabs[0].top) > 1) out.push(`tab ${t.i} wraps to another row`);
    const prev = m.tabs[k - 1];
    if (prev && (t.left < prev.right - 0.5 || t.textLeft < prev.textRight - 0.5)) out.push(`tab ${t.i} overlaps tab ${prev.i}`);
  });
  return out;
}

/** El aspecto se guarda en la cuenta del demo. Con next dev el servidor a veces se reinicia por memoria: se reintenta. */
async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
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

test('Ajustes: las pestañas de arriba no se pisan a 390 (tacto) ni a 1280, en los cinco aspectos', async ({ browser, request, baseURL }) => {
  test.setTimeout(900_000);
  const combos: Combo[] = [
    ...LOOKS.flatMap((look) => (['light', 'dark'] as const).map((theme) => ({ look, theme, width: 390 as const }))),
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), width: 1280 as const })),
  ];
  const found: string[] = [];
  try {
    for (const combo of combos) {
      await setLook(request, combo.look);
      const ctx = await openCombo(browser, baseURL!, combo);
      const page = await ctx.newPage();
      try {
        for (const p of PAGES) {
          const where = `${p.name} ${combo.width} ${combo.look} ${combo.theme}`;
          // Con next dev la primera carga compila la ruta: se reintenta hasta que las pestañas están.
          await expect(async () => {
            await page.goto(p.url, { waitUntil: 'domcontentloaded' });
            await expect(page.getByTestId('settings-tabs')).toBeVisible({ timeout: 30_000 });
          }).toPass({ timeout: 240_000 });
          await expect(page.locator('html')).toHaveAttribute('data-look', combo.look);
          await settle(page);
          // La activa se corre a la vista después de hidratar.
          await expect.poll(async () => activeInView(await measure(page)), { timeout: 10_000 }).toBe(true).catch(() => {});
          const m = await measure(page);
          found.push(...problems(m).map((x) => `${where}: ${x}`));
          if (combo.width === 390) {
            // Las de Track no entran a 390: la prueba mira una fila que scrollea en su caja.
            if (p.name === 'track') expect(m.nav.scrolls).toBe(true);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-tabs-${p.name}-390-${combo.look}-${combo.theme}.png` });
          }

          // Teclado: de la activa a la vecina con Tab (o Shift+Tab si es la última); el foco se ve y la pestaña queda a la vista.
          const tabs = page.getByTestId('settings-tabs').locator('a');
          const activeIndex = m.tabs.findIndex((t) => t.active);
          const last = activeIndex === m.tabs.length - 1;
          const next = tabs.nth(last ? activeIndex - 1 : activeIndex + 1);
          if (activeIndex >= 0 && m.tabs.length > 1) {
            await tabs.nth(activeIndex).focus();
            await page.keyboard.press(last ? 'Shift+Tab' : 'Tab');
            await expect(next).toBeFocused();
            const ring = await next.evaluate((el) => {
              const s = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              const nav = el.closest('nav')!.getBoundingClientRect();
              return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), inView: r.left >= nav.left - 1 && r.right <= nav.right + 1 };
            });
            if (ring.style === 'none' || ring.width < 1) found.push(`${where}: no visible focus ring`);
            if (!ring.inView) found.push(`${where}: the focused tab is outside the strip`);
            if (SHOTS && combo.width === 390) await page.getByTestId('settings-tabs').screenshot({ path: `${SHOTS}/settings-tabs-${p.name}-390-${combo.look}-${combo.theme}-focus.png` });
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
