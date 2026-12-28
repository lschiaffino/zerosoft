import { expect, test, type Page } from '@playwright/test';

/**
 * Aspecto Líquido en modo oscuro: los botones secundarios del CRM (lista, ficha,
 * vista previa de un lead, dashboards) se leen como botones. Antes el borde era
 * blanco al 10 % sobre el fondo casi negro y no se veían (styles/looks.css,
 * tokens --glass-btn*). Se mide el borde ya compuesto sobre el fondo de Líquido
 * oscuro (--wall, #0c0b0b): con 10 % daba un contraste de ~1,3; ahora ~1,9.
 * El aspecto es de la cuenta: corre con un usuario y un workspace propios.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const MIN_BORDER_CONTRAST = 1.6;
/** Lo que styles/looks.css trata como botón secundario (también un .btn a secas). */
const SECONDARY = '.btn-secondary, .btn-outline, .btn:not(.btn-primary, .btn-solid, .btn-ghost, .btn-chrome, .btn-chrome-outline, .btn-invert, .btn-invert-solid, .btn-danger)';

/** Contraste del borde de cada botón secundario visible contra el fondo de Líquido oscuro. */
async function secondaryBorders(page: Page, root = 'body') {
  return page.evaluate(
    ({ root, SECONDARY }) => {
      const wall = [12, 11, 11];
      const parse = (c: string): [number, number, number, number] | null => {
        const srgb = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)$/);
        if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
        const rgb = c.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
        if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
        return null;
      };
      const lum = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const out: Array<{ what: string; contrast: number }> = [];
      const scope = document.querySelector(root);
      if (!scope) return out;
      for (const el of Array.from(scope.querySelectorAll<HTMLElement>(SECONDARY))) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || !el.checkVisibility()) continue;
        // Un segmento elegido (Tabla / Board) va lleno con el color de la app.
        if (['aria-pressed', 'aria-selected', 'aria-current'].some((a) => el.getAttribute(a) && el.getAttribute(a) !== 'false')) continue;
        const cs = getComputedStyle(el);
        if (parseFloat(cs.borderTopWidth) === 0) continue;
        const c = parse(cs.borderTopColor);
        if (!c) continue;
        const [cr, cg, cb, a] = c;
        const mixed = [cr * a + wall[0] * (1 - a), cg * a + wall[1] * (1 - a), cb * a + wall[2] * (1 - a)];
        const L1 = lum(mixed);
        const L2 = lum(wall);
        out.push({
          what: `${el.className} ${el.dataset.testid ?? ''}`.trim(),
          contrast: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05),
        });
      }
      return out;
    },
    { root, SECONDARY },
  );
}

function expectVisible(rows: Array<{ what: string; contrast: number }>, label: string) {
  expect(rows.length, `${label}: sin botones secundarios para medir`).toBeGreaterThan(0);
  const faint = rows.filter((r) => r.contrast < MIN_BORDER_CONTRAST).map((r) => `${r.what} ${r.contrast.toFixed(2)}`);
  expect(faint, `${label}: bordes casi invisibles`).toEqual([]);
}

/**
 * Contraste del fondo de la etiqueta de etapa contra la caja de la tabla, ya compuestos sobre el fondo de
 * Líquido oscuro. Antes el esmalte de la etiqueta y el vidrio de la caja tenían el mismo tono (~1,0).
 */
async function stageBadgeContrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string): number[] | null => {
      const srgb = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)$/);
      if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
      const rgb = c.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
      if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
      return null;
    };
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const badge = document.querySelector<HTMLElement>('[data-testid="leads-table"] [data-testid="lead-stage-badge"]');
    const box = badge?.closest<HTMLElement>('.table-wrap');
    const b = badge && parse(getComputedStyle(badge).backgroundColor);
    const w = box && parse(getComputedStyle(box).backgroundColor);
    if (!b || !w) return null;
    const boxOnWall = over(w, [12, 11, 11]);
    const L1 = lum(over(b, boxOnWall));
    const L2 = lum(boxOnWall);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  });
}

test('Líquido oscuro: la etapa del lead se ve como etiqueta en la tabla', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const email = `liquid-badge-${uid()}@crm-liquid-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL! },
    { name: 'zs_theme', value: 'dark', url: baseURL! },
  ]);
  try {
    const req = ctx.request;
    const onboard = await req.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Liquid', locale: 'en', apps: ['crm'] } });
    expect(onboard.ok(), await onboard.text()).toBe(true);
    await req.post('/api/tours', { data: { kind: 'off', off: true } });
    expect((await req.put('/api/profile/look', { data: { look: 'liquid' } })).ok()).toBe(true);
    const lead = await req.post('/api/crm/leads', { data: { name: `Liquid badge ${uid()}` } });
    expect(lead.ok(), await lead.text()).toBe(true);

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', 'liquid');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('leads-table').getByTestId('lead-stage-badge').first()).toBeVisible();
    const contrast = await stageBadgeContrast(page);
    expect(contrast, 'sin colores para medir').not.toBeNull();
    expect(contrast!, 'la etiqueta de etapa no se distingue de la caja').toBeGreaterThan(1.25);
  } finally {
    await ctx.close();
  }
});

test('Líquido oscuro: los botones secundarios del CRM se ven', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const email = `liquid-${uid()}@crm-liquid-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL! },
    { name: 'zs_theme', value: 'dark', url: baseURL! },
  ]);
  try {
    const req = ctx.request;
    const onboard = await req.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Liquid', locale: 'en', apps: ['crm'] } });
    expect(onboard.ok(), await onboard.text()).toBe(true);
    await req.post('/api/tours', { data: { kind: 'off', off: true } });
    expect((await req.put('/api/profile/look', { data: { look: 'liquid' } })).ok()).toBe(true);
    const contact = await req.post('/api/crm/contacts', { data: { firstName: 'Liquid', lastName: `Dark${uid()}` } });
    expect(contact.ok(), await contact.text()).toBe(true);
    const { id: contactId } = (await contact.json()) as { id: string };
    const lead = await req.post('/api/crm/leads', { data: { name: `Liquid lead ${uid()}` } });
    expect(lead.ok(), await lead.text()).toBe(true);
    const dash = await req.post('/api/crm/dashboards', { data: { name: `Liquid ${uid()}`, template: 'sales', visibility: 'everyone' } });
    expect(dash.ok(), await dash.text()).toBe(true);
    const { id: dashId } = (await dash.json()) as { id: string };

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', 'liquid');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expectVisible(await secondaryBorders(page), 'lista de contactos');

    await page.goto(`/en/app/crm/contacts/${contactId}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-quick-note')).toBeVisible();
    expectVisible(await secondaryBorders(page), 'ficha del contacto');

    await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
    await page.getByTestId('leads-table').getByTestId('record-name').first().click();
    const preview = page.getByTestId('record-preview');
    await expect(preview.getByTestId('preview-quick-note')).toBeVisible();
    expectVisible(await secondaryBorders(page, '[data-testid="record-preview"]'), 'vista previa del lead');

    await page.goto(`/en/app/crm/dashboards?d=${dashId}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('cdb-actions')).toBeVisible();
    expectVisible(await secondaryBorders(page), 'dashboards');
  } finally {
    await ctx.close();
  }
});
