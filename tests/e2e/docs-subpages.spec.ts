import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: subpáginas dentro de la página, como en Notion. `/page` crea una subpágina y deja su link en la
 * línea, `[[` ofrece crear la que no existe, "Link to page" abre el buscador y las subpáginas sin link en
 * el texto se listan al pie de la página madre.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string };
type DocPage = { id: string; title: string; parent_id: string | null; content: Block[] };

async function createPage(request: APIRequestContext, data: Record<string, unknown>) {
  const res = await request.post('/api/docs/pages', { data });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as DocPage;
}

const getPage = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/docs/pages/${id}`)).json()) as DocPage;

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(p: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: `${SHOTS}/docs-subpages-${name}.png` });
}

const treeRow = (p: Page, title: string) => p.locator('.docs-tree-row', { hasText: title });

test('Docs: /page crea una subpágina, deja su bloque en la página y entra a escribirla', async ({ request, page: p }) => {
  const tag = uid();
  const parent = await createPage(request, { title: `Wiki ${tag}` });
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });

  await p.locator('.docs-blocks .docs-editable').first().click();
  await p.keyboard.type('Intro');
  await p.keyboard.press('Enter');
  await p.keyboard.type('/page');
  const menu = p.locator('.docs-command-menu');
  await expect(menu.locator('.docs-command-item').first()).toHaveText(/^Page/);
  await shot(p, 'slash-menu');
  await p.keyboard.press('Enter');

  // Se entra a la subpágina nueva: sin título, colgada de la madre y marcada en el árbol.
  await expect(p).not.toHaveURL(new RegExp(`${parent.id}$`), { timeout: 15_000 });
  await expect(p).toHaveURL(/\/en\/app\/docs\/[0-9a-f-]{36}$/);
  const childId = p.url().split('/').pop()!;
  expect((await getPage(request, childId)).parent_id).toBe(parent.id);
  await expect(p.locator('.docs-tree-row.active')).toBeVisible();
  await expect(treeRow(p, `Wiki ${tag}`).locator('.docs-tree-chevron')).toHaveAttribute('aria-expanded', 'true');

  // La madre quedó con el texto y, debajo, el bloque de la subpágina (sin el "/page").
  await expect
    .poll(async () => (await getPage(request, parent.id)).content.map((b) => [b.type, b.content]), { timeout: 10_000 })
    .toEqual([['paragraph', 'Intro'], ['subpage', expect.stringContaining(`data-page="${childId}"`)]]);

  // Se le pone título y, al volver, el link lo muestra.
  await p.locator('.docs-title').click();
  await p.keyboard.type(`Guía ${tag}`);
  await expect.poll(async () => (await getPage(request, childId)).title, { timeout: 10_000 }).toBe(`Guía ${tag}`);
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  // Es un bloque propio (una fila), con el título actual de la subpágina.
  const block = p.getByTestId('docs-subpage-block');
  await expect(block).toHaveCount(1);
  const link = block.locator('a');
  await expect(link).toHaveText(`Guía ${tag}`);
  // Ya está linkeada en el texto: no se repite en la lista del pie.
  await expect(p.getByTestId('docs-subpages')).toHaveCount(0);
  await shot(p, 'parent-with-link');
  await link.click();
  await expect(p).toHaveURL(new RegExp(`/en/app/docs/${childId}$`));
});

test('Docs: [[ ofrece crear la página que no existe y se sigue escribiendo en la misma línea', async ({ request, page: p }) => {
  const tag = uid();
  const parent = await createPage(request, { title: `Madre ${tag}` });
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });

  await p.locator('.docs-blocks .docs-editable').first().click();
  await p.keyboard.type(`Ver [[Nueva ${tag}`);
  const create = p.locator('.docs-mention-create');
  await expect(create).toHaveText(`New subpage “Nueva ${tag}”`);
  await shot(p, 'mention-create');
  await create.click();

  const link = p.locator('.docs-editable a[data-page]');
  await expect(link).toHaveText(`Nueva ${tag}`);
  await expect(p).toHaveURL(new RegExp(`${parent.id}$`));
  const childId = (await link.getAttribute('data-page'))!;
  const child = await getPage(request, childId);
  expect(child.parent_id).toBe(parent.id);
  expect(child.title).toBe(`Nueva ${tag}`);

  // El árbol la muestra sin recargar, y lo que se escribe después no se pierde con ese refresco.
  await expect(treeRow(p, `Nueva ${tag}`)).toBeVisible({ timeout: 15_000 });
  await p.keyboard.type('y sigo');
  await expect(p.locator('.docs-blocks .docs-editable').first()).toContainText(`Ver Nueva ${tag} y sigo`);
  await expect
    .poll(async () => (await getPage(request, parent.id)).content[0]?.content ?? '', { timeout: 10_000 })
    .toMatch(new RegExp(`^Ver <a [^>]*data-page="${childId}"[^>]*>Nueva ${tag}</a> y sigo$`));
  await expect(p.locator('.docs-blocks .docs-editable').first()).toContainText(`Ver Nueva ${tag} y sigo`);
  await expect(p.getByTestId('docs-subpages')).toHaveCount(0);

  // Con un título que ya existe no se ofrece crear otra.
  await p.keyboard.press('Enter');
  await p.keyboard.type(`[[Nueva ${tag}`);
  await expect(p.locator('.docs-mention-item', { hasText: `Nueva ${tag}` }).first()).toBeVisible();
  await expect(p.locator('.docs-mention-create')).toHaveCount(0);
  // Esc cierra el buscador.
  await p.keyboard.press('Escape');
  await expect(p.locator('.docs-mention-popover')).toHaveCount(0);
});

test('Docs: "Link to page" del menú / abre el buscador de páginas', async ({ request, page: p }) => {
  const tag = uid();
  const target = await createPage(request, { title: `Destino ${tag}` });
  const source = await createPage(request, { title: `Origen ${tag}` });
  await p.goto(`/en/app/docs/${source.id}`, { waitUntil: 'networkidle' });

  await p.locator('.docs-blocks .docs-editable').first().click();
  await p.keyboard.type('Mirá /link to');
  await expect(p.locator('.docs-command-menu .docs-command-item').first()).toHaveText(/^Link to page/);
  await p.keyboard.press('Enter');
  await expect(p.locator('.docs-command-menu')).toHaveCount(0);
  const popover = p.locator('.docs-mention-popover');
  await expect(popover).toBeVisible();
  await p.keyboard.type(`Destino ${tag}`);
  await expect(popover.locator('.docs-mention-item', { hasText: `Destino ${tag}` }).first()).toBeVisible();
  await p.keyboard.press('Enter');

  const link = p.locator('.docs-editable a[data-page]');
  await expect(link).toHaveText(`Destino ${tag}`);
  await expect(link).toHaveAttribute('data-page', target.id);
  await expect(p.locator('.docs-blocks .docs-editable').first()).not.toContainText('[[');
  await expect
    .poll(async () => (await getPage(request, source.id)).content[0]?.content ?? '', { timeout: 10_000 })
    .toMatch(new RegExp(`^Mirá <a [^>]*data-page="${target.id}"`));
});

test('Docs: las subpáginas sin link en el texto se listan al pie de la madre, también en el teléfono', async ({ request, page: p }) => {
  const tag = uid();
  const parent = await createPage(request, { title: `Índice ${tag}` });
  const linked = await createPage(request, { title: `Linkeada ${tag}`, parent_id: parent.id });
  const loose = await createPage(request, { title: `Suelta ${tag}`, parent_id: parent.id });
  const grandchild = await createPage(request, { title: `Nieta ${tag}`, parent_id: loose.id });
  const res = await request.patch(`/api/docs/pages/${parent.id}`, {
    data: { content: [{ id: 'a', type: 'paragraph', content: `<a href="/app/docs/${linked.id}" data-page="${linked.id}">Linkeada</a>` }] },
  });
  expect(res.ok()).toBeTruthy();

  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  const list = p.getByTestId('docs-subpages');
  await expect(list).toBeVisible();
  // Solo la hija directa que el texto no menciona: ni la linkeada ni la nieta.
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect(list.getByRole('link', { name: `Suelta ${tag}` })).toHaveAttribute('href', `/en/app/docs/${loose.id}`);
  await expect(list).not.toContainText(`Nieta ${tag}`);
  await shot(p, 'footer-list');

  // Una página sin subpáginas no muestra la lista.
  await p.goto(`/en/app/docs/${grandchild.id}`, { waitUntil: 'networkidle' });
  await expect(p.getByTestId('docs-subpages')).toHaveCount(0);

  // 390px: sin scroll lateral y con filas que se pueden tocar.
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  const row = p.getByTestId('docs-subpages').getByRole('link', { name: `Suelta ${tag}` });
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(p, 'footer-list-390');
  await row.click();
  await expect(p).toHaveURL(new RegExp(`/en/app/docs/${loose.id}$`));
});

test('Docs: el bloque de una subpágina se abre con Enter, borrarlo no borra la página y mudarla lleva su fila a la página nueva', async ({ request, page: p }) => {
  const tag = uid();
  const parent = await createPage(request, { title: `Madre ${tag}` });
  const other = await createPage(request, { title: `Otra ${tag}` });
  const child = await createPage(request, { title: `Hija ${tag}`, parent_id: parent.id });
  const second = await createPage(request, { title: `Segunda ${tag}`, parent_id: parent.id });
  const linkTo = (x: DocPage) => `<a href="/app/docs/${x.id}" data-page="${x.id}">${x.title}</a>`;
  const res = await request.patch(`/api/docs/pages/${parent.id}`, {
    data: {
      content: [
        { id: 'p1', type: 'paragraph', content: 'Arriba' },
        { id: 's1', type: 'subpage', content: linkTo(child) },
        { id: 's2', type: 'subpage', content: linkTo(second) },
        { id: 'p2', type: 'paragraph', content: `Y un link en el texto: ${linkTo(child)}` },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  const blocks = p.getByTestId('docs-subpage-block');
  await expect(blocks).toHaveCount(2);
  await expect(blocks.first()).toHaveText(`Hija ${tag}`);
  await shot(p, 'block');
  // 390 px: la fila entra y se puede tocar.
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  await expect(blocks.first()).toBeVisible();
  expect((await blocks.first().locator('a').boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(p, 'block-390');
  await p.setViewportSize({ width: 1280, height: 720 });
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });

  // Con el foco en el bloque, Enter abre la subpágina.
  await blocks.nth(1).focus();
  await p.keyboard.press('Enter');
  await expect(p).toHaveURL(new RegExp(`/en/app/docs/${second.id}$`));
  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });

  // Borrar el bloque no borra la subpágina: pasa a la lista del pie.
  await blocks.nth(1).focus();
  await p.keyboard.press('Backspace');
  await expect(blocks).toHaveCount(1);
  await expect(p.getByTestId('docs-subpages')).toContainText(`Segunda ${tag}`);
  await expect
    .poll(async () => (await getPage(request, parent.id)).content.map((b) => b.id), { timeout: 10_000 })
    .toEqual(['p1', 's1', 'p2']);
  const kept = await getPage(request, second.id);
  expect(kept.parent_id).toBe(parent.id);
  expect((kept as DocPage & { archived?: boolean }).archived ?? false).toBe(false);

  // Mudar la hija a otra página: su bloque se va de la madre; el link escrito en el texto queda.
  const moved = await request.patch(`/api/docs/pages/${child.id}`, { data: { parent_id: other.id } });
  expect(moved.ok(), await moved.text()).toBeTruthy();
  expect((await getPage(request, parent.id)).content.map((b) => b.id)).toEqual(['p1', 'p2']);
  await p.reload({ waitUntil: 'networkidle' });
  await expect(blocks).toHaveCount(0);
  await expect(p.locator('.docs-editable a[data-page]')).toHaveText(`Hija ${tag}`);
  // En la página nueva su fila queda al final (y por eso no se repite en la lista del pie).
  await p.goto(`/en/app/docs/${other.id}`, { waitUntil: 'networkidle' });
  await expect(blocks).toHaveCount(1);
  await expect(blocks.first()).toHaveText(`Hija ${tag}`);
  await expect(p.getByTestId('docs-subpages')).toHaveCount(0);
});

test('Docs: soltar la fila de una subpágina sobre otra página del árbol muda la subpágina', async ({ request, page: p }) => {
  const tag = uid();
  const parent = await createPage(request, { title: `Origen ${tag}` });
  const dest = await createPage(request, { title: `Destino ${tag}` });
  const child = await createPage(request, { title: `Viajera ${tag}`, parent_id: parent.id });
  const res = await request.patch(`/api/docs/pages/${parent.id}`, {
    data: {
      content: [
        { id: 'p1', type: 'paragraph', content: 'Arriba' },
        { id: 's1', type: 'subpage', content: `<a href="/app/docs/${child.id}" data-page="${child.id}">${child.title}</a>` },
        { id: 'p2', type: 'paragraph', content: 'Abajo' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  await p.goto(`/en/app/docs/${parent.id}`, { waitUntil: 'networkidle' });
  const row = p.getByTestId('docs-subpage-block');
  await expect(row).toHaveCount(1);
  const target = treeRow(p, `Destino ${tag}`);
  await expect(target).toBeVisible();

  // Se arrastra de su asa hasta la página del árbol: la página de destino se marca.
  await row.hover();
  const grip = p.locator('.docs-block-outer', { has: row }).locator('.docs-block-grip');
  const from = (await grip.boundingBox())!;
  const to = (await target.boundingBox())!;
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(from.x - 30, from.y + 10, { steps: 4 });
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(target).toHaveClass(/block-drop/);
  await shot(p, 'drag-to-tree');
  // Fuera del árbol la marca se va; de vuelta encima, se suelta.
  await p.mouse.move(to.x + to.width + 300, to.y + 200, { steps: 6 });
  await expect(target).not.toHaveClass(/block-drop/);
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await p.mouse.up();

  // La subpágina cuelga de la página de destino, y su fila se fue de acá y quedó al final de allá.
  await expect.poll(async () => (await getPage(request, child.id)).parent_id, { timeout: 10_000 }).toBe(dest.id);
  await expect(row).toHaveCount(0);
  await expect(target).not.toHaveClass(/block-drop/);
  await expect
    .poll(async () => (await getPage(request, parent.id)).content.map((b) => b.id), { timeout: 10_000 })
    .toEqual(['p1', 'p2']);
  const moved = (await getPage(request, dest.id)).content.filter((b) => b.type === 'subpage');
  expect(moved).toHaveLength(1);
  expect(moved[0].content).toContain(`data-page="${child.id}"`);
  await p.goto(`/en/app/docs/${dest.id}`, { waitUntil: 'networkidle' });
  await expect(row).toHaveText(`Viajera ${tag}`);
});

