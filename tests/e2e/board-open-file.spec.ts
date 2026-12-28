import { expect, test, type Page } from '@playwright/test';
import { pngWithScene, unsafe } from './helpers/board-scene';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Board: "Abrir" (menú y ⌘O / Ctrl+O) es el de la pizarra, no el de Excalidraw. Lo abierto pasa por el mismo filtro
 * que lo soltado: sin embebidos, iframes ni links que no sean http(s). Si la pizarra tiene algo, pide confirmar antes
 * de reemplazarla.
 */

type El = { id: string; type: string; isDeleted?: boolean; link?: string | null };

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.BOARD_OPEN_SHOTS || '';

const live = async (page: Page) =>
  ((await page.evaluate(() => (window as unknown as { __boardApi: { getSceneElements: () => unknown[] } }).__boardApi.getSceneElements() as never)) as El[]).filter(
    (e) => !e.isDeleted,
  );

async function newBoard(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/boards', { data: { name: `${name} ${Date.now()}`, locale: 'en' } });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { id: string }).id;
}

async function openBoard(page: Page, id: string) {
  await page.goto(`/en/app/board/${id}`);
  await expect(page.locator('.excalidraw')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __boardApi?: unknown }).__boardApi));
}

/** Un rectángulo pegado (así la pizarra no está vacía). */
async function addShape(page: Page) {
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const clip = JSON.stringify({
    type: 'excalidraw/clipboard',
    elements: [{ x: 0, y: 0, width: 120, height: 60, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, locked: false, id: 'keep', type: 'rectangle' }],
    files: {},
  });
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, clip);
  await expect.poll(async () => (await live(page)).length, { timeout: 15_000 }).toBe(1);
}

const sceneFile = (prefix: string) => ({
  name: 'board.png',
  mimeType: 'image/png',
  buffer: pngWithScene({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements: unsafe(prefix), appState: { viewBackgroundColor: '#ffffff' }, files: {} }),
});

/** Abre el archivo desde el menú del lienzo. */
async function openFromMenu(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  // El que se ve (en el teléfono Excalidraw tiene otro botón de menú).
  await page.locator('.main-menu-trigger:visible, [data-testid="main-menu-trigger"]:visible').first().click();
  // El "Abrir" de Excalidraw no está: solo el de la pizarra.
  await expect(page.locator('[data-testid="load-button"]')).toHaveCount(0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15_000 }), page.getByTestId('board-menu-open').click()]);
  await chooser.setFiles(file);
}

/** Abre el archivo con el atajo. */
async function openWithShortcut(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15_000 }), page.keyboard.press('ControlOrMeta+o')]);
  await chooser.setFiles(file);
}

test.describe('Abrir un archivo en la pizarra', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('confirma antes de reemplazar, filtra lo abierto y avisa si no es una pizarra', async ({ page }) => {
    const outside: string[] = [];
    await page.context().route(/\.invalid\/|youtube\.com|ytimg\.com/, (route) => {
      outside.push(new URL(route.request().url()).host);
      return route.abort();
    });
    await openBoard(page, await newBoard(page, 'Open'));
    await addShape(page);
    const dialog = page.getByRole('alertdialog');

    // Cancelar deja la pizarra como estaba.
    await openFromMenu(page, sceneFile('cancel'));
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Replace this board?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect((await live(page)).map((e) => e.type)).toEqual(['rectangle']);

    // Con el atajo y confirmando: la escena reemplaza la pizarra, filtrada.
    await openWithShortcut(page, sceneFile('open'));
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Replace' }).click();
    await expect.poll(async () => (await live(page)).map((e) => e.id).sort().join(','), { timeout: 15_000 }).toBe('open-diamond,open-rect');
    const els = await live(page);
    expect(els.map((e) => e.type)).not.toContain('embeddable');
    expect(els.map((e) => e.type)).not.toContain('iframe');
    expect(els.find((e) => e.type === 'rectangle')?.link).toBe('https://example.com/spec');
    expect(els.find((e) => e.type === 'diamond')?.link ?? null).toBeNull();
    await expect(page.locator('.excalidraw iframe')).toHaveCount(0);

    // Algo que no es una pizarra: se avisa y no cambia nada.
    await openFromMenu(page, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('just some notes') });
    await expect(page.getByText('This file can’t be opened as a board or a shape library.')).toBeVisible();
    expect((await live(page)).map((e) => e.id).sort().join(',')).toBe('open-diamond,open-rect');
    await page.waitForTimeout(1000);
    expect(outside).toEqual([]);
  });

  test('en una pizarra vacía abre sin preguntar', async ({ page }) => {
    await openBoard(page, await newBoard(page, 'Open empty'));
    await openFromMenu(page, sceneFile('empty'));
    await expect.poll(async () => (await live(page)).map((e) => e.id).sort().join(','), { timeout: 15_000 }).toBe('empty-diamond,empty-rect');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  // Un teléfono de verdad: pantalla táctil (pointer: coarse), donde los botones del pie miden al menos 40px.
  test.describe('en el teléfono', () => {
    test.use({ hasTouch: true });

    for (const look of LOOKS) {
      test(`la confirmación en el teléfono: aspecto ${look}, claro y oscuro`, async ({ page, request, baseURL }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(PHONE);
        const id = await newBoard(page, `Open ${look}`);
        await openBoard(page, id);
        await addShape(page);
        try {
          for (const theme of ['light', 'dark'] as const) {
            expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
            await setTheme(page.context(), baseURL!, theme);
            await openBoard(page, id);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await openFromMenu(page, sceneFile(`p-${look}-${theme}`));
            const dialog = page.getByRole('alertdialog');
            await expect(dialog).toBeVisible();
            // Entra en la pantalla, sin scroll de costado, con botones de al menos 40px.
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
            const box = (await dialog.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
            for (const name of ['Cancel', 'Replace']) {
              expect((await dialog.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(40);
            }
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/board-open-390-${look}-${theme}.png` });
            await dialog.getByRole('button', { name: 'Cancel' }).click();
            await expect(dialog).toBeHidden();
          }
        } finally {
          await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => undefined);
        }
      });
    }
  });
});
