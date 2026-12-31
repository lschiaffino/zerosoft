import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: la búsqueda de páginas (⌘P) muestra el fragmento donde está lo buscado, pone primero la página
 * que tiene la frase tal cual y abre el resultado en ese bloque (baja hasta ahí y lo marca un momento).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number; collapsed?: boolean };

async function pageWith(request: APIRequestContext, title: string, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-search-${name}.png` });
}

const block = (page: Page, id: string) => page.locator(`[data-block-anchor="${id}"]`);

async function search(page: Page, query: string) {
  await page.keyboard.press('ControlOrMeta+p');
  const dialog = page.getByTestId('docs-switcher');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Search pages' }).fill(query);
  return dialog;
}

test('Docs: buscar una frase abre la página en el bloque donde está', async ({ request, page }) => {
  const tag = uid();
  const filler = Array.from({ length: 60 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', content: `Relleno ${i}: el plan ${tag} de siempre, sin novedades.` }));
  const minuta = await pageWith(request, `Minuta ${uid()}`, [
    { id: 'top', type: 'paragraph', content: `Arranque ${tag} de la reunión.` },
    ...filler,
    { id: 'target', type: 'paragraph', content: `Acordamos el <strong>plan ${tag} definitivo</strong> para marzo.` },
    { id: 'tg', type: 'toggle', content: 'Detalles cerrados', collapsed: true },
    { id: 'hidden', type: 'paragraph', content: `Adentro: presupuesto ${tag} oculto.`, indent: 1 },
    { id: 'end', type: 'paragraph', content: 'Fin.' },
  ]);
  // Más nueva, con las mismas palabras pero sueltas: va después de la que tiene la frase.
  const loose = await pageWith(request, `Suelta ${uid()}`, [
    { id: 'a', type: 'paragraph', content: `Un definitivo cualquiera.` },
    { id: 'b', type: 'paragraph', content: `El plan de ayer, ${tag}.` },
  ]);

  await page.goto(`/en/app/docs/${loose.id}`, { waitUntil: 'networkidle' });
  const dialog = await search(page, `plan ${tag} definitivo`);
  const options = dialog.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(2);
  // Primero la página con la frase; el fragmento es el del bloque donde está, con las palabras marcadas.
  await expect(options.first()).toContainText('Minuta');
  await expect(options.first().locator('.docs-switcher-snippet')).toContainText(`Acordamos el plan ${tag} definitivo para marzo`);
  await expect(options.first().locator('.docs-switcher-snippet')).not.toContainText('Relleno');
  await expect(options.first().locator('.docs-switcher-snippet mark').first()).toHaveText(/plan/i);
  await shot(page, 'results');

  // Enter: abre la página en ese bloque, a la vista y marcado.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/en/app/docs/${minuta.id}#target$`));
  await expect(block(page, 'target')).toHaveClass(/is-linked/);
  await expect(block(page, 'target')).toBeInViewport();
  await expect(block(page, 'top')).not.toBeInViewport();
  expect(Math.abs((await page.getByRole('banner').first().boundingBox())!.y)).toBeLessThanOrEqual(1);
  await shot(page, 'landed');

  // En la página ya abierta: no navega, sube hasta el bloque.
  const again = await search(page, `arranque ${tag}`);
  await expect(again.getByRole('listbox').getByRole('option').first()).toContainText('Minuta');
  await page.keyboard.press('Enter');
  await expect(again).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/en/app/docs/${minuta.id}#top$`));
  await expect(block(page, 'top')).toHaveClass(/is-linked/);
  await expect(block(page, 'top')).toBeInViewport();

  // Lo buscado está dentro de un toggle cerrado: el toggle se abre y se marca el bloque (como en Notion).
  const third = await search(page, `presupuesto ${tag} oculto`);
  await expect(third.getByRole('listbox').getByRole('option').first().locator('.docs-switcher-snippet')).toContainText(`presupuesto ${tag} oculto`);
  await page.keyboard.press('Enter');
  await expect(block(page, 'hidden')).toHaveClass(/is-linked/);
  await expect(block(page, 'hidden')).toBeInViewport();

  // Esc cierra la búsqueda; un resultado por título abre la página sin ancla.
  const fourth = await search(page, 'Suelta');
  await page.keyboard.press('Escape');
  await expect(fourth).toHaveCount(0);
  const fifth = await search(page, 'Suelta');
  await fifth.getByRole('listbox').getByRole('option').first().click();
  await expect(page).toHaveURL(new RegExp(`/en/app/docs/[0-9a-f-]{36}$`));
});

test('Docs: la búsqueda en el teléfono entra en la pantalla y lleva al bloque', async ({ request, page }) => {
  const tag = uid();
  const doc = await pageWith(request, `Notas ${uid()}`, [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', content: `Renglón ${i} de relleno para que la página sea larga.` })),
    { id: 'target', type: 'paragraph', content: `La decisión ${tag} quedó tomada en la reunión del jueves con todo el equipo presente.` },
  ]);
  const other = await pageWith(request, `Otra ${uid()}`, [{ id: 'a', type: 'paragraph', content: 'Nada' }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/docs/${other.id}`, { waitUntil: 'networkidle' });
  const dialog = await search(page, `decisión ${tag}`);
  const option = dialog.getByRole('listbox').getByRole('option').first();
  await expect(option.locator('.docs-switcher-snippet')).toContainText(`decisión ${tag}`);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'results-390');
  await option.click();
  await expect(page).toHaveURL(new RegExp(`/en/app/docs/${doc.id}#target$`));
  await expect(block(page, 'target')).toBeInViewport();
  // Solo se desplazó el contenido: la barra de la app sigue arriba, sin un hueco encima.
  expect(Math.abs((await page.getByRole('banner').first().boundingBox())!.y)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'landed-390');
});
