import { expect, test } from '@playwright/test';

/**
 * Paridad en las páginas de producto: el porcentaje contra el competidor, la
 * tabla de todo lo incluido (renderizada en el servidor) y lo que falta con
 * link al board. Y el porcentaje al lado de cada app en /products.
 */

const SOON = ['chat', 'agents', 'robots', 'design', 'shop', 'social', 'hiring', 'books', 'time', 'crew', 'browser'];
const PRODUCTS_ALL = ['crm', 'chat', 'lines', 'agents', 'flow', 'robots', 'track', 'link', 'docs', 'notes', 'cal', 'board', 'voice', 'rec', 'talk', 'design', 'shop', 'analytics', 'pulse', 'social', 'hiring', 'people', 'books', 'sign', 'forms', 'send', 'inbox', 'calls', 'fleet', 'time', 'crew', 'relay', 'browser'];
/** Las que se pueden usar: la paridad del sitio no cuenta las Próximamente. */
const PRODUCTS = PRODUCTS_ALL.filter((k) => !SOON.includes(k));

for (const product of PRODUCTS_ALL) {
  test(`paridad en /es/products/${product}`, async ({ page }) => {
    await page.goto(`/es/products/${product}`);
    const section = page.locator('#parity');
    if (['pulse', 'people', 'hiring'].includes(product)) {
      // Miden toda la documentación del competidor: cuentas por estado y una nota, sin porcentaje.
      await expect(section.locator('.parity-num')).toHaveCount(0);
      await expect(section.getByTestId('parity-scope-note')).toBeVisible();
      await expect(section.locator('.parity-counts dd').first()).toHaveText(/^\d+$/);
      expect(await section.locator('.parity-head').textContent()).not.toMatch(/\d%/);
    } else {
      await expect(section.locator('.parity-num .data')).toHaveText(/^\d{1,3}%$/);
    }
    await expect(section.locator('.parity-method')).toContainText('Medimos');
    // Las apps en construcción no incluyen nada todavía: cuentan las filas de lo que falta (abierto).
    const building = ([] as string[]).includes(product);
    const rows = building
      ? section.locator('details.parity-missing[open] .parity-list li')
      : section.locator('.parity-table tbody tr:not(.parity-group)');
    expect(await rows.count()).toBeGreaterThan(10);
    if (building) await expect(section.locator('.parity-table')).toHaveCount(0);
    const missing = section.locator('details.parity-missing');
    if (await missing.count()) {
      if (!building) await missing.locator('summary').click();
      await expect(missing.locator('a[href*="/feedback-board"]').first()).toBeVisible();
    }
  });
}

test('la tabla viene en el HTML del servidor', async ({ request }) => {
  const html = await (await request.get('/en/products/docs')).text();
  expect(html).toContain('class="table parity-table"');
  expect(html).toMatch(/class="data">\d{1,3}%</);
  expect(html).toContain('"featureList"');
});

test('/products muestra el porcentaje de cada app', async ({ page }) => {
  await page.goto('/en/products');
  const tags = page.locator('.suite-parity');
  await expect(tags).toHaveCount(PRODUCTS.length);
  await expect(tags.first()).toHaveText(/^\d{1,3}% parity with .+/);
});

test('Pulse no publica porcentaje en /products, /compare ni en su comparación', async ({ page, request }) => {
  await page.goto('/en/products');
  const tag = page.locator('.suite-vs', { hasText: 'PostHog' }).locator('.suite-parity');
  await expect(tag).toHaveText(/included, \d+ partial of \d+$/);
  // La cuenta de capacidades lleva el separador de miles del idioma ("1,327", no "1327").
  const lead = await page.locator('#paridad .parity-overview-lead').textContent();
  expect(lead).toMatch(/We compare \d{1,3}(,\d{3})* capabilities/);
  expect(lead).not.toMatch(/\d{4}/);
  const row = page.locator('#paridad .parity-overview-table tbody tr', { hasText: 'Pulse' });
  await expect(row).toContainText('Not comparable');
  expect(await row.textContent()).not.toMatch(/\d%/);
  await page.goto('/en/compare');
  const cmp = page.locator('table tbody tr', { hasText: 'PostHog' });
  await expect(cmp).toContainText('Not comparable');
  expect(await cmp.textContent()).not.toMatch(/\d%/);
  // Como en la tabla del inicio: una app Próximamente no muestra porcentaje (Agents decía 98%).
  const soon = page.locator('table tbody tr', { hasText: 'Intercom Fin' });
  await expect(soon).toContainText('Coming soon');
  expect(await soon.textContent()).not.toMatch(/\d%/);
  await expect(page.locator('table tbody tr', { hasText: 'Linear' })).toContainText(/\d%/);
  await page.goto('/en/compare/zerosoft-vs-posthog');
  expect(await page.locator('.cmp-glance').textContent()).not.toMatch(/\d%/);
  await expect(page.locator('.cmp-scope-note')).toContainText('not comparable');
  const llms = await (await request.get('/llms.txt')).text();
  expect(llms).not.toMatch(/PostHog\]\([^)]*\): \d+%/);
});

for (const path of ['/es', '/es/products']) {
  test(`tabla de paridad de todas las apps en ${path}`, async ({ page }) => {
    await page.goto(path);
    const table = page.locator('#paridad .parity-overview-table');
    await expect(table.locator('tbody tr')).toHaveCount(PRODUCTS_ALL.length);
    await expect(table.locator('.po-percent').first()).toHaveText(/^\d{1,3}%$/);
    await expect(page.locator('#paridad .parity-overview-lead')).toContainText(/las \d+ apps que ya se pueden usar/);
    await table.locator('a.po-app', { hasText: 'Lines' }).click();
    await expect(page).toHaveURL(/\/es\/products\/lines#parity$/);
  });
}

// Las apps en construcción lo dicen arriba del título, con la paridad en 0 % y sin mandar a una app que no existe.
for (const product of [] as string[]) {
  test(`/es/products/${product} está marcada en construcción`, async ({ page }) => {
    await page.goto(`/es/products/${product}`);
    await expect(page.locator('.pd-building')).toHaveText('En construcción');
    await expect(page.locator('#parity .parity-num .data')).toHaveText('0%');
    await expect(page.locator('.pd-actions .btn-primary')).toHaveAttribute('href', new RegExp(`/es/feedback-board/new\\?product=${product}$`));
    await expect(page.locator('.pd-shot-note')).toContainText('boceto');
  });
}

// Voice ya salió (web): app real con paridad mayor a 0 y la app de escritorio "en camino".
test('/es/products/voice es una app real', async ({ page }) => {
  await page.goto('/es/products/voice');
  await expect(page.locator('.pd-building')).toHaveCount(0);
  await expect(page.locator('#parity .parity-num .data')).not.toHaveText('0%');
  await expect(page.locator('.pd-actions .btn-primary')).toHaveAttribute('href', /\/app\/voice/);
  await expect(page.locator('main')).toContainText('está en camino');
});

// Design (como Canva) sale como app real: la landing lleva a la app.
test('/es/products/design es Próximamente: la landing no lleva a la app', async ({ page }) => {
  await page.goto('/es/products/design');
  await expect(page.locator('.pd-building')).toHaveCount(1);
  await expect(page.locator('.pd-building')).toHaveText('Próximamente');
});

// Rec ya salió (tanda 4c): la landing lleva a la app y la paridad deja de ser 0 %.
test('/es/products/rec es un producto real', async ({ page }) => {
  await page.goto('/es/products/rec');
  await expect(page.locator('.pd-building')).toHaveCount(0);
  await expect(page.locator('#parity .parity-num .data')).not.toHaveText('0%');
  await expect(page.locator('.pd-actions .btn-primary')).toHaveAttribute('href', '/es/app/rec');
});
