import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { LOOKS } from '../../lib/look';
import { switchLook } from './helpers/look';

/** Docs: tono de piel de los emojis en el selector de íconos y en `:nombre` (como en Notion). */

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
  await page.screenshot({ path: `${SHOTS}/docs-emoji-skin-${name}.png` });
}

async function openPicker(page: Page) {
  // Con ícono, se abre desde el ícono; sin ícono, desde "Add icon" (aparece al pasar por el título).
  const iconBtn = page.locator('.docs-page-header .docs-icon');
  if (await iconBtn.count()) await iconBtn.click();
  else {
    await page.locator('.docs-title').hover();
    await page.getByRole('button', { name: 'Add icon' }).click();
  }
  const picker = page.getByRole('dialog', { name: 'Pick icon' });
  await expect(picker).toBeVisible();
  // El botón de tono aparece cuando llega el conjunto completo.
  await expect(picker.getByTestId('emoji-skin-tone')).toBeVisible({ timeout: 60_000 });
  return picker;
}

test('Docs: el tono de piel se elige una vez y vale para el selector y para `:nombre`', async ({ request, page }) => {
  const doc = await newPage(request, `Tono ${uid()}`);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('zs.emoji.skinTone'));
  const picker = await openPicker(page);
  const toneBtn = picker.getByTestId('emoji-skin-tone');
  const tones = picker.getByRole('radiogroup', { name: 'Skin tone' });

  // Por defecto, amarillo.
  await expect(picker.getByRole('button', { name: '👋', exact: true })).toBeVisible();
  await expect(toneBtn).toHaveAccessibleName('Skin tone: Default');

  // Seis tonos; Esc cierra solo la fila y deja el selector abierto.
  await toneBtn.click();
  await expect(tones.getByRole('radio')).toHaveCount(6);
  await expect(tones.getByRole('radio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(tones).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(toneBtn).toBeFocused();

  // Tono medio: las manos cambian, las caras no.
  await toneBtn.click();
  await shot(page, 'tones');
  await tones.getByRole('radio', { name: 'Medium', exact: true }).click();
  await expect(tones).toHaveCount(0);
  await expect(toneBtn).toHaveAccessibleName('Skin tone: Medium');
  await expect(picker.getByRole('button', { name: '👋🏽', exact: true })).toBeVisible();
  await expect(picker.getByRole('button', { name: '👋', exact: true })).toHaveCount(0);
  await expect(picker.getByRole('button', { name: '😀', exact: true })).toBeVisible();

  // Por nombre también sale con tono, y Enter elige ese.
  const search = picker.getByRole('searchbox', { name: 'Search icons…' });
  await search.fill('waving hand');
  await expect(picker.locator('.emoji-picker-item').first()).toHaveText('👋🏽');
  await search.press('Enter');
  await expect(picker).toHaveCount(0);
  await expect.poll(() => icon(request, doc.id), { timeout: 30_000 }).toBe('👋🏽');

  // `:nombre` en el texto usa el mismo tono, en la lista y cerrado con los dos puntos.
  const first = page.locator('.docs-blocks .docs-editable').first();
  await first.click();
  const popover = page.getByTestId('docs-emoji-popover');
  await page.keyboard.type('Hola :thumbsu');
  await expect(popover.getByRole('option').first()).toHaveText(/👍🏽/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Chau :wave:');
  await expect(first).toHaveText('Chau 👋🏽');

  // Queda guardado: después de recargar sigue el mismo tono, y volver al amarillo también se recuerda.
  await page.reload({ waitUntil: 'networkidle' });
  const again = await openPicker(page);
  await expect(again.getByTestId('emoji-skin-tone')).toHaveAccessibleName('Skin tone: Medium');
  await expect(again.getByRole('button', { name: '👋🏽', exact: true })).toBeVisible();
  await again.getByTestId('emoji-skin-tone').click();
  await again.getByRole('radio', { name: 'Default' }).click();
  await expect(again.getByRole('button', { name: '👋', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('zs.emoji.skinTone'))).toBeNull();

  // Un clic afuera cierra todo, con la fila de tonos abierta incluida.
  await again.getByTestId('emoji-skin-tone').click();
  await page.locator('.docs-blocks .docs-editable').first().click();
  await expect(again).toHaveCount(0);
});

test('Docs: el botón de tono entra y se puede tocar en los cinco aspectos, claro y oscuro, y a 390', async ({ request, page, baseURL }) => {
  // Diez pasadas (cinco aspectos por dos anchos), cada una con su carga de página.
  test.setTimeout(300_000);
  const doc = await newPage(request, `Tono aspectos ${uid()}`);
  // Con ícono puesto, el selector se abre desde el ícono a cualquier ancho.
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { icon: '📄' } })).ok()).toBe(true);
  try {
    for (const [i, look] of LOOKS.entries()) {
      await switchLook(page, look, request);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const picker = await openPicker(page);
          await picker.getByTestId('emoji-skin-tone').click();
          const radios = picker.getByRole('radiogroup', { name: 'Skin tone' }).getByRole('radio');
          await expect(radios).toHaveCount(6);
          const box = (await picker.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          for (const el of await radios.all()) {
            const r = (await el.boundingBox())!;
            expect(r.x).toBeGreaterThanOrEqual(box.x - 1);
            expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width + 1);
            expect(r.height).toBeGreaterThanOrEqual(28);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await shot(page, `${look}-${theme}-${width}`);
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await expect(picker).toHaveCount(0);
        });
      }
    }
  } finally {
    expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  }
});

test('Docs: en un teléfono el botón y los tonos miden 40 px o más', async ({ request, browser, baseURL }) => {
  const doc = await newPage(request, `Tono tel ${uid()}`);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  try {
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    await page.locator('.docs-title').click();
    await page.getByRole('button', { name: 'Add icon' }).click();
    const picker = page.getByRole('dialog', { name: 'Pick icon' });
    const toneBtn = picker.getByTestId('emoji-skin-tone');
    await expect(toneBtn).toBeVisible({ timeout: 60_000 });
    const b = (await toneBtn.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(40);
    expect(b.height).toBeGreaterThanOrEqual(40);
    await toneBtn.click();
    for (const el of await picker.getByRole('radio').all()) {
      const r = (await el.boundingBox())!;
      expect(r.width).toBeGreaterThanOrEqual(40);
      expect(r.height).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, 'phone');
  } finally {
    await phone.close();
  }
});
