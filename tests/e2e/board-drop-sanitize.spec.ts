import { expect, test, type Page } from '@playwright/test';
import { pngWithScene, svgWithScene, unsafe } from './helpers/board-scene';

/**
 * Board: lo que se suelta sobre la pizarra pasa por el mismo filtro que lo pegado. Un PNG con la escena adentro, un
 * .excalidrawlib y las formas arrastradas desde una biblioteca entran sin iframes ni embebidos, y sin links que no
 * sean http(s). Nada de lo soltado carga otra página.
 */

type El = { id: string; type: string; isDeleted?: boolean; link?: string | null };

// ---------- En la página ----------

const elements = (page: Page) =>
  page.evaluate(() => (window as unknown as { __boardApi: { getSceneElements: () => unknown[] } }).__boardApi.getSceneElements() as never) as Promise<El[]>;
const live = async (page: Page) => (await elements(page)).filter((e) => !e.isDeleted);

/** Suelta sobre el lienzo un archivo (bytes en base64) y/o datos con su tipo, como lo haría el navegador. */
async function drop(page: Page, opts: { file?: { b64: string; name: string; type: string }; data?: Record<string, string> }) {
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = (await canvas.boundingBox())!;
  await page.evaluate(
    ({ file, data, x, y }) => {
      const dt = new DataTransfer();
      if (file) {
        const bytes = Uint8Array.from(atob(file.b64), (c) => c.charCodeAt(0));
        dt.items.add(new File([bytes], file.name, { type: file.type }));
      }
      for (const [type, value] of Object.entries(data ?? {})) dt.setData(type, value);
      const target = document.querySelector('.excalidraw canvas.interactive')!;
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      }
    },
    { ...opts, x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
}

async function openBoard(page: Page, name: string) {
  const res = await page.request.post('/api/boards', { data: { name: `${name} ${Date.now()}`, locale: 'en' } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/en/app/board/${id}`);
  await expect(page.locator('.excalidraw')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __boardApi?: unknown }).__boardApi));
}

function guardOutside(page: Page): string[] {
  const outside: string[] = [];
  void page.context().route(/\.invalid\/|youtube\.com|ytimg\.com/, (route) => {
    outside.push(new URL(route.request().url()).host);
    return route.abort();
  });
  return outside;
}

function expectClean(els: El[], prefix: string) {
  const types = els.map((e) => e.type);
  expect(types).not.toContain('embeddable');
  expect(types).not.toContain('iframe');
  expect(els.find((e) => e.id.startsWith(prefix) && e.type === 'rectangle')?.link).toBe('https://example.com/spec');
  expect(els.find((e) => e.id.startsWith(prefix) && e.type === 'diamond')?.link ?? null).toBeNull();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('una escena soltada (PNG, PNG con otro nombre, SVG) entra sin iframes ni embebidos', async ({ page }) => {
  const outside = guardOutside(page);
  await openBoard(page, 'Drop png');
  const scene = (prefix: string) => ({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements: unsafe(prefix), appState: { viewBackgroundColor: '#ffffff' }, files: {} });
  // Excalidraw decide por el contenido: un PNG llamado .jpg también carga la escena, igual que un SVG que la trae
  // adentro. (Los archivos que no son imágenes los toma antes la pizarra como tarjetas de archivo.)
  const variants = [
    { prefix: 'png', file: (s: unknown) => ({ b64: pngWithScene(s).toString('base64'), name: 'board.png', type: 'image/png' }) },
    { prefix: 'jpg', file: (s: unknown) => ({ b64: pngWithScene(s).toString('base64'), name: 'board.jpg', type: 'image/jpeg' }) },
    { prefix: 'svg', file: (s: unknown) => ({ b64: svgWithScene(s).toString('base64'), name: 'board.svg', type: 'image/svg+xml' }) },
  ];
  for (const v of variants) {
    await drop(page, { file: v.file(scene(v.prefix)) });
    await expect.poll(async () => (await live(page)).map((e) => e.id).sort().join(','), { timeout: 15_000 }).toBe(`${v.prefix}-diamond,${v.prefix}-rect`);
    expectClean(await live(page), v.prefix);
  }
  await expect(page.locator('.excalidraw iframe')).toHaveCount(0);

  // Una imagen común se sigue insertando como imagen, donde se suelta.
  const plain = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await drop(page, { file: { b64: plain.toString('base64'), name: 'dot.png', type: 'image/png' } });
  await expect.poll(async () => (await live(page)).filter((e) => e.type === 'image').length, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(1000);
  expect(outside).toEqual([]);
});

test('las formas arrastradas de una biblioteca y lo que entra a la biblioteca quedan filtrados', async ({ page }) => {
  const outside = guardOutside(page);
  await openBoard(page, 'Drop lib');
  const before = (await live(page)).length;

  // Formas arrastradas desde una biblioteca: se insertan en el lienzo.
  // Un ítem con elements y otro que es la lista de elementos (formato viejo, que Excalidraw también acepta).
  const dragged = JSON.stringify({ type: 'excalidrawlib', version: 2, source: 'https://excalidraw.com', libraryItems: [{ id: 'drag-item', status: 'unpublished', created: 1, elements: unsafe('drag') }, [unsafe('bare')[1], unsafe('bare')[2]]] });
  await drop(page, { data: { 'application/vnd.excalidrawlib+json': dragged } });
  await expect.poll(async () => (await live(page)).length, { timeout: 15_000 }).toBe(before + 2);
  const inserted = await live(page);
  // Excalidraw les cambia los ids al insertarlas: se miran por tipo.
  const types = inserted.map((e) => e.type);
  expect(types).not.toContain('embeddable');
  expect(types).not.toContain('iframe');
  expect(inserted.find((e) => e.type === 'rectangle')?.link).toBe('https://example.com/spec');
  expect(inserted.find((e) => e.type === 'diamond')?.link ?? null).toBeNull();

  // Lo que entra a la biblioteca (que es del workspace: del catálogo o importado de un archivo) queda filtrado.
  // (Un .excalidrawlib soltado sobre el editor lo toma antes la pizarra como tarjeta de archivo.)
  await page.evaluate(
    (items) => (window as unknown as { __boardApi: { updateLibrary: (o: unknown) => Promise<unknown> } }).__boardApi.updateLibrary({ libraryItems: items, merge: true }),
    [
      { id: 'lib-mixed', status: 'unpublished', created: 1, elements: unsafe('lib') },
      { id: 'lib-only-embed', status: 'unpublished', created: 2, elements: [unsafe('emb')[1]] },
    ],
  );
  await expect
    .poll(async () => ((await (await page.request.get('/api/boards/library')).json()) as { libraryItems: Array<{ id: string }> }).libraryItems.map((i) => i.id), { timeout: 15_000 })
    .toContain('lib-mixed');
  const saved = ((await (await page.request.get('/api/boards/library')).json()) as { libraryItems: Array<{ id: string; elements: El[] }> }).libraryItems;
  expect(saved.map((i) => i.id)).not.toContain('lib-only-embed');
  expectClean(saved.find((i) => i.id === 'lib-mixed')!.elements, 'lib');
  await expect(page.locator('.excalidraw iframe')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(outside).toEqual([]);
});
