import { expect, test, type Page } from '@playwright/test';

/**
 * Board: lo que se suelta sobre la pizarra pasa por el mismo filtro que lo pegado. Un PNG con la escena adentro, un
 * .excalidrawlib y las formas arrastradas desde una biblioteca entran sin iframes ni embebidos, y sin links que no
 * sean http(s). Nada de lo soltado carga otra página.
 */

type El = { id: string; type: string; isDeleted?: boolean; link?: string | null };

const base = { x: 0, y: 0, width: 160, height: 80, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, locked: false };
const unsafe = (prefix: string) => [
  { ...base, id: `${prefix}-rect`, type: 'rectangle', link: 'https://example.com/spec' },
  { ...base, id: `${prefix}-embed`, type: 'embeddable', x: 200, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
  { ...base, id: `${prefix}-frame`, type: 'iframe', x: 400, customData: { generationData: { status: 'done', html: '<script>fetch("https://drop-probe.invalid/x")</script>' } } },
  { ...base, id: `${prefix}-diamond`, type: 'diamond', x: 600, link: 'javascript:alert(1)' },
];

// ---------- Un PNG con la escena adentro (como lo exporta Excalidraw con "incluir escena") ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** PNG de 1x1 con la escena en un chunk tEXt (la clave es el tipo de Excalidraw). */
function pngWithScene(scene: unknown): Buffer {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const iend = png.length - 12;
  const text = chunk('tEXt', Buffer.concat([Buffer.from('application/vnd.excalidraw+json\0', 'latin1'), Buffer.from(JSON.stringify(scene), 'latin1')]));
  return Buffer.concat([png.subarray(0, iend), text, png.subarray(iend)]);
}

/** SVG con la escena en el comentario que lee Excalidraw (payload versión 2: base64 del JSON). */
function svgWithScene(scene: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(scene), 'latin1').toString('base64');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><!-- svg-source:excalidraw --><!-- payload-type:application/vnd.excalidraw+json --><!-- payload-version:2 --><!-- payload-start -->${payload}<!-- payload-end --><rect width="10" height="10"/></svg>`,
    'utf8',
  );
}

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
