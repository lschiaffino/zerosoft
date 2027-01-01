import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › Cmd+F también encuentra las filas de una base que se ven en la vista abierta (como el
 * resto de la página), las recorre y las marca. Reemplazar no toca las bases. Con la página
 * bloqueada, cambiar de vista vuelve a contar sin que cambien los bloques. Workspace propio: el
 * recorrido por aspectos cambia el de la cuenta.
 */

ownWorkspace('docs-find-database');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-find-database-${name}.png` });
}

type Block = { id: string; type: string; content: string; [k: string]: unknown };
const T = '2026-12-01T00:00:00.000Z';
const row = (id: string, values: Record<string, unknown>) => ({ id, values, created_at: T, updated_at: T });

/** Un párrafo y una base con dos vistas: la tabla (todas las filas) y una lista que filtra q > 5. */
const BLOCKS = (): Block[] => [
  { id: 'a', type: 'paragraph', content: 'Acme kickoff on Monday' },
  {
    id: 'db',
    type: 'database',
    content: '',
    db: {
      title: 'Tasks',
      properties: [
        { id: 'n', name: 'Name', type: 'title' },
        { id: 'q', name: 'Points', type: 'number' },
      ],
      rows: [row('r1', { n: 'Acme launch', q: 1 }), row('r2', { n: 'Acme review', q: 9 }), row('r3', { n: '', q: 8 })],
      views: [
        { id: 'v1', name: 'All', type: 'table' },
        { id: 'v2', name: 'Big', type: 'list', filters: [{ id: 'f', property: 'q', op: 'gt', value: 5 }] },
      ],
      active_view: 'v1',
    },
  },
  { id: 'z', type: 'paragraph', content: 'Last line' },
];

async function pageWith(request: APIRequestContext, title: string, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc.id;
}

async function saved(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });

async function openFind(page: Page, id: string, query: string) {
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('docs-database')).toBeVisible();
  await editable(page, 'Last line').click();
  await page.keyboard.press('ControlOrMeta+f');
  const bar = page.getByTestId('docs-find');
  const input = bar.getByRole('textbox', { name: 'Find in page' });
  await input.fill(query);
  return { bar, input };
}

/** Texto de la coincidencia actual y si está adentro de una base. */
const currentMatch = (page: Page) =>
  page.evaluate(() => {
    const h = (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('docs-find-current');
    const r = h ? Array.from(h)[0] : null;
    return r ? { text: r.toString(), inDb: !!r.startContainer.parentElement?.closest('.docs-db-wrap') } : null;
  });

test('Docs: Cmd+F finds the rows of a database, steps to them and Replace leaves them alone', async ({ page, request }) => {
  const id = await pageWith(request, `Find db ${uid()}`, BLOCKS());
  const { bar, input } = await openFind(page, id, 'acme');
  const count = page.getByTestId('docs-find-count');
  // El párrafo y las dos filas de la tabla; el título de la base y los encabezados no cuentan.
  await expect(count).toHaveText('1/3');

  await input.press('Enter');
  await expect(count).toHaveText('2/3');
  expect(await currentMatch(page)).toEqual({ text: 'Acme', inDb: true });
  await expect(page.locator('.docs-db-tr[data-row="r1"]')).toBeInViewport();
  await shot(page, 'table-1280-light');

  // La fila sin nombre muestra "Untitled", que es relleno: no se encuentra.
  await input.fill('untitled');
  await expect(count).toHaveText('No results');

  // Reemplazar cambia el párrafo y pasa de largo las filas de la base.
  await input.fill('acme');
  await expect(count).toHaveText('1/3');
  await bar.getByRole('button', { name: 'Find and replace' }).click();
  await bar.getByRole('textbox', { name: 'Replace with' }).fill('Globex');
  await bar.getByRole('button', { name: 'Replace all' }).click();
  await expect(count).toHaveText('Replaced 1');
  await expect(editable(page, 'kickoff')).toHaveText('Globex kickoff on Monday');
  await expect.poll(async () => (await saved(request, id))[0].content, { timeout: 15_000 }).toBe('Globex kickoff on Monday');
  const db = (await saved(request, id)).find((b) => b.id === 'db') as unknown as { db: { rows: Array<{ values: { n: string } }> } };
  expect(db.db.rows.map((r) => r.values.n)).toEqual(['Acme launch', 'Acme review', '']);

  // Con solo coincidencias de la base, Reemplazar queda apagado.
  await input.fill('review');
  await expect(count).toHaveText('1/1');
  await expect(bar.getByRole('button', { name: 'Replace all' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Replace', exact: true })).toBeDisabled();
});

test('Docs: on a locked page, switching the database view counts its rows again', async ({ page, request }) => {
  const id = await pageWith(request, `Find locked db ${uid()}`, BLOCKS());
  expect((await request.patch(`/api/docs/pages/${id}`, { data: { locked: true } })).ok()).toBeTruthy();
  await openFind(page, id, 'acme');
  const count = page.getByTestId('docs-find-count');
  await expect(count).toHaveText('1/3');
  // En lectura la vista cambia solo en esta pestaña (no cambian los bloques): "Big" deja una fila con Acme.
  await page.getByTestId('docs-database').getByRole('tab', { name: 'Big' }).click();
  await expect(page.getByTestId('docs-db-list')).toBeVisible();
  await expect(count).toHaveText(/^[12]\/2$/);
  // Las dos que quedan: el párrafo y el título de la fila en la lista.
  const where = await page.evaluate(() => {
    const reg = (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights;
    return [...(reg.get('docs-find') ?? []), ...(reg.get('docs-find-current') ?? [])]
      .map((r) => (r.startContainer.parentElement?.closest('.docs-db-list-title') ? 'list' : r.startContainer.parentElement?.closest('.docs-editable') ? 'text' : 'other'))
      .sort();
  });
  expect(where).toEqual(['list', 'text']);
});

test('Docs: a database match fits at 390 in the five looks, light and dark', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 150_000 : 600_000);
  const id = await pageWith(request, `Phone db ${uid()}`, BLOCKS());
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        const { input } = await openFind(page, id, 'acme review');
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.getByTestId('docs-find-count')).toHaveText('1/1');
        await input.press('Enter');
        expect(await currentMatch(page)).toEqual({ text: 'Acme review', inDb: true });
        await expect(page.locator('.docs-db-tr[data-row="r2"] .docs-db-title-text')).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});
