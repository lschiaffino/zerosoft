import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › Historial › "Comparar con la actual": traer de vuelta un solo bloque (uno quitado o uno cambiado)
 * sin pisar el resto de la página. Notion solo restaura la página entera. Pasa por el editor: se guarda
 * como cualquier edición y ⌘Z lo deshace. Sin permiso de edición (página bloqueada) no hay botón.
 * Workspace propio: el recorrido por aspectos cambia el de la cuenta.
 */

ownWorkspace('docs-version-restore-block');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-version-restore-block-${name}.png` });
}

type Block = { id: string; type: string; content: string; [k: string]: unknown };

/** Página con una versión guardada (`then`) y el contenido de ahora (`now`). */
async function pageWithVersion(request: APIRequestContext, then: Block[], now: Block[]) {
  const res = await request.post('/api/docs/pages', { data: { title: `Restore one block ${uid()}` } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { id } = (await res.json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${id}`, { data: { content: then } })).ok()).toBeTruthy();
  expect((await request.post(`/api/docs/pages/${id}/versions`)).ok()).toBeTruthy();
  expect((await request.patch(`/api/docs/pages/${id}`, { data: { content: now } })).ok()).toBeTruthy();
  return id;
}

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

const THEN: Block[] = [
  { id: 'a', type: 'paragraph', content: 'Intro as it was' },
  { id: 'x', type: 'paragraph', content: 'Step two, deleted later' },
  { id: 'b', type: 'paragraph', content: 'Closing line' },
];
const NOW: Block[] = [
  { id: 'a', type: 'paragraph', content: 'Intro rewritten' },
  { id: 'b', type: 'paragraph', content: 'Closing line' },
  { id: 'c', type: 'paragraph', content: 'Added after the version' },
];

async function openCompare(page: Page, id: string) {
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  await page.locator('.docs-versions-row').first().click();
  await page.getByRole('tab', { name: 'Compare with now' }).click();
  await expect(page.getByTestId('docs-diff')).toBeVisible();
}

test('Docs history: restore one removed block and one changed block, then undo', async ({ page, request }) => {
  const id = await pageWithVersion(request, THEN, NOW);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openCompare(page, id);
  const diff = page.getByTestId('docs-diff');
  // Lo agregado después no se "restaura" (sería borrarlo): solo lo quitado y lo cambiado.
  await expect(diff.locator('[data-kind="added"]').getByTestId('docs-diff-restore')).toHaveCount(0);
  await expect(diff.getByTestId('docs-diff-restore')).toHaveCount(2);
  await shot(page, 'before-1280');

  await diff.locator('[data-kind="removed"]').getByRole('button', { name: /Restore this block: Step two/ }).click();
  await expect(page.locator('.docs-versions-restored')).toContainText('Block restored');
  await expect(page.locator('.docs-versions-restored')).toBeFocused();
  // Vuelve entre los bloques que lo rodeaban; lo demás queda como está ahora.
  await expect(page.locator('.docs-blocks .docs-editable', { hasText: 'Step two, deleted later' })).toBeVisible();
  await expect
    .poll(async () => (await content(request, id)).map((b) => `${b.id}:${b.content}`), { timeout: 15_000 })
    .toEqual(['a:Intro rewritten', 'x:Step two, deleted later', 'b:Closing line', 'c:Added after the version']);

  await diff.locator('[data-kind="changed"]').getByTestId('docs-diff-restore').click();
  await expect.poll(async () => (await content(request, id))[0].content, { timeout: 15_000 }).toBe('Intro as it was');
  // Ya no queda nada para restaurar; lo agregado después sigue.
  await expect(diff.getByTestId('docs-diff-restore')).toHaveCount(0);
  await expect(diff.locator('[data-kind="added"]')).toContainText('Added after the version');
  await shot(page, 'after-1280');

  // ⌘Z en la página deshace la última restauración.
  await page.locator('.docs-blocks .docs-editable', { hasText: 'Closing line' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await content(request, id))[0].content, { timeout: 15_000 }).toBe('Intro rewritten');
  expect((await content(request, id)).map((b) => b.id)).toEqual(['a', 'x', 'b', 'c']);
  // El panel sigue a la página: el aviso se va y el bloque deshecho se puede restaurar otra vez.
  await expect(page.locator('.docs-versions-restored')).toHaveText('');
  // La comparación es por palabra: "rewritten" vuelve como lo insertado después de la versión.
  await expect(diff.locator('[data-kind="changed"] ins')).toHaveText('rewritten');
  await expect(diff.locator('[data-kind="changed"]').getByTestId('docs-diff-restore')).toHaveCount(1);
});

test('Docs history: without edit access (locked page) there is no Restore block', async ({ page, request }) => {
  const id = await pageWithVersion(request, THEN, NOW);
  expect((await request.patch(`/api/docs/pages/${id}`, { data: { locked: true } })).ok()).toBeTruthy();
  await openCompare(page, id);
  await expect(page.getByTestId('docs-diff').locator('[data-kind="removed"]')).toBeVisible();
  await expect(page.getByTestId('docs-diff-restore')).toHaveCount(0);
});

test('Docs history restore at 390 in the five looks, light and dark: no sideways scroll, 40px targets', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 150_000 : 600_000);
  const id = await pageWithVersion(
    request,
    [...THEN, { id: 'long', type: 'paragraph', content: 'A paragraph with a fairly long sentence that has to wrap inside the narrow panel on a phone' }],
    NOW,
  );
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        await openCompare(page, id);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const buttons = page.getByTestId('docs-diff-restore');
        await expect(buttons).toHaveCount(3);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        for (const b of await buttons.all()) {
          await b.scrollIntoViewIfNeeded();
          const box = await b.boundingBox();
          expect(box).not.toBeNull();
          expect(box!.height).toBeGreaterThanOrEqual(40);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        }
        await buttons.first().scrollIntoViewIfNeeded();
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});
