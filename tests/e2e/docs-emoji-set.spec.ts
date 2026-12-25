import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/** Docs: todos los emojis en el selector de íconos y por nombre con `:` (inglés, español y portugués). */

const uid = () => Math.random().toString(36).slice(2, 8);

async function newPage(request: APIRequestContext, title: string) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: [{ id: 'a', type: 'paragraph', content: '' }] } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}

const icon = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { icon: string | null }).icon;

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-emoji-set-${name}.png` });
}

test('Docs: el selector de íconos tiene todos los emojis, por grupo y por nombre', async ({ request, page }) => {
  const doc = await newPage(request, `Emojis ${uid()}`);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.locator('.docs-title').hover();
  await page.getByRole('button', { name: 'Add icon' }).click();
  const picker = page.getByRole('dialog', { name: 'Pick icon' });
  await expect(picker).toBeVisible();

  // Los grupos llegan aparte: cuando están, hay una fila de atajos y más de mil emojis.
  const groups = picker.getByRole('toolbar', { name: 'Emoji groups' });
  await expect(groups).toBeVisible({ timeout: 60_000 });
  await expect(groups.getByRole('button')).toHaveCount(9);
  expect(await picker.locator('.emoji-picker-item').count()).toBeGreaterThan(1800);
  await shot(page, 'picker');

  // El atajo de Banderas lleva la lista hasta ese grupo.
  const flag = picker.getByRole('button', { name: '🇦🇷', exact: true });
  await expect(flag).not.toBeInViewport();
  await groups.getByRole('button', { name: 'Flags' }).click();
  await expect(picker.locator('[data-emoji-group="flags"] .emoji-picker-cat-name')).toBeInViewport();
  await shot(page, 'flags');

  // Por nombre, en español y en portugués; con texto en la búsqueda no hay atajos.
  const search = picker.getByRole('searchbox', { name: 'Search icons…' });
  await search.fill('jirafa');
  await expect(groups).toHaveCount(0);
  await expect(picker.locator('.emoji-picker-item')).toHaveText(['🦒']);
  await search.fill('girafa');
  await expect(picker.locator('.emoji-picker-item')).toHaveText(['🦒']);
  await search.fill('zzzzqq');
  await expect(picker.getByText('No icons found')).toBeVisible();
  // Enter elige el primer resultado.
  await search.fill('bandera argent');
  await expect(picker.locator('.emoji-picker-item')).toHaveText(['🇦🇷']);
  await search.press('Enter');
  await expect(picker).toHaveCount(0);
  await expect(page.locator('.docs-page-header .docs-icon')).toContainText('🇦🇷');
  await expect.poll(() => icon(request, doc.id), { timeout: 30_000 }).toBe('🇦🇷');

  // Esc cierra el selector y un clic afuera también.
  await page.locator('.docs-page-header .docs-icon').click();
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await page.locator('.docs-page-header .docs-icon').click();
  await expect(picker).toBeVisible();
  await page.locator('.docs-blocks .docs-editable').first().click();
  await expect(picker).toHaveCount(0);
});

test('Docs: `:nombre` escribe cualquier emoji', async ({ request, page }) => {
  const doc = await newPage(request, `Emoji nombre ${uid()}`);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const first = page.locator('.docs-blocks .docs-editable').first();
  await first.click();
  const popover = page.getByTestId('docs-emoji-popover');

  // Con los dos puntos se pide el conjunto completo; la jirafa no estaba entre los de siempre.
  // Si todavía no llegó, se vuelve a escribir el nombre (la lista se arma con cada tecla).
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Zoo :jiraf');
    await expect(popover.getByRole('option').first()).toHaveText(/🦒\s*:jirafa:/, { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  await shot(page, 'popover');
  await page.keyboard.press('Enter');
  await expect(popover).toHaveCount(0);
  await expect(first).toContainText('🦒');

  // Cerrado con los segundos dos puntos, sin elegir nada.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Vamos :flag_ar:');
  await expect(first).toHaveText('Vamos 🇦🇷');
  // Los de siempre siguen primero.
  await page.keyboard.type(' :fueg');
  await expect(popover.getByRole('option').first()).toHaveText(/🔥\s*:fuego:/);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
});

test('Docs: el selector de íconos entra en un teléfono y cada emoji se puede tocar', async ({ request, browser, baseURL }) => {
  const doc = await newPage(request, `Emojis tel ${uid()}`);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  try {
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    // En el teléfono "Add icon" aparece al tocar el título.
    await page.locator('.docs-title').click();
    await page.getByRole('button', { name: 'Add icon' }).click();
    const picker = page.getByRole('dialog', { name: 'Pick icon' });
    const groups = picker.getByRole('toolbar', { name: 'Emoji groups' });
    await expect(groups).toBeVisible({ timeout: 60_000 });
    const box = (await picker.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const item = (await picker.locator('.emoji-picker-item').first().boundingBox())!;
    expect(item.width).toBeGreaterThanOrEqual(40);
    expect(item.height).toBeGreaterThanOrEqual(40);
    const group = (await groups.getByRole('button').first().boundingBox())!;
    expect(group.width).toBeGreaterThanOrEqual(40);
    expect(group.height).toBeGreaterThanOrEqual(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, '390');
  } finally {
    await phone.close();
  }
});
