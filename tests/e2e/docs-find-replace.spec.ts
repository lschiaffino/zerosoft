import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › Cmd+F › Reemplazar, como Notion: una coincidencia o todas (título, texto y celdas) en un
 * solo paso que ⌘Z deshace. Las negritas se conservan y los links a páginas no se tocan. Sin permiso
 * de edición (página bloqueada) la barra solo busca. Workspace propio: el recorrido por aspectos
 * cambia el de la cuenta.
 */

ownWorkspace('docs-find-replace');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-find-replace-${name}.png` });
}

type Block = { id: string; type: string; content: string; [k: string]: unknown };

async function pageWith(request: APIRequestContext, title: string, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc.id;
}

async function saved(request: APIRequestContext, id: string): Promise<{ title: string; content: Block[] }> {
  return (await (await request.get(`/api/docs/pages/${id}`)).json()) as { title: string; content: Block[] };
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });

const BLOCKS = (): Block[] => [
  { id: 'a', type: 'paragraph', content: 'Kickoff with Acme on Monday' },
  { id: 'b', type: 'paragraph', content: 'Send <strong>acme</strong> the plan' },
  { id: 'c', type: 'table', content: '', rows: [['Client', 'Owner'], ['ACME', 'Ana']] },
  { id: 'd', type: 'paragraph', content: 'Last line' },
];

async function openReplace(page: Page, id: string) {
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Last line').click();
  await page.keyboard.press('ControlOrMeta+f');
  const bar = page.getByTestId('docs-find');
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('acme');
  await bar.getByRole('button', { name: 'Find and replace' }).click();
  const field = bar.getByRole('textbox', { name: 'Replace with' });
  await expect(field).toBeFocused();
  return { bar, field };
}

test('Docs: replace one match, then all of them, keeping bold, and undo it in one step', async ({ page, request }) => {
  const id = await pageWith(request, `Acme notes ${uid()}`, BLOCKS());
  const { bar, field } = await openReplace(page, id);
  const count = page.getByTestId('docs-find-count');
  await expect(count).toHaveText('1/4');

  await field.fill('Globex');
  await field.press('Enter');
  await expect(count).toHaveText('1/3');
  await expect.poll(async () => (await saved(request, id)).title, { timeout: 15_000 }).toMatch(/^Globex notes /);

  await bar.getByRole('button', { name: 'Replace all' }).click();
  await expect(count).toHaveText('Replaced 3');
  await expect(editable(page, 'Kickoff')).toHaveText('Kickoff with Globex on Monday');
  await expect(editable(page, 'Send')).toContainText('Send Globex the plan');
  await expect(editable(page, 'Send').locator('strong')).toHaveText('Globex');
  await expect(page.locator('.docs-table-cell[data-cell="1:0"]')).toHaveText('Globex');
  await expect
    .poll(async () => (await saved(request, id)).content.map((b) => b.content).join(' | '), { timeout: 15_000 })
    .toContain('Send <strong>Globex</strong> the plan');
  await shot(page, 'after-1280');

  // Un solo ⌘Z deshace el "Reemplazar todo" entero (el título ya estaba cambiado antes).
  await bar.getByRole('textbox', { name: 'Replace with' }).press('Escape');
  await expect(bar).toBeHidden();
  await editable(page, 'Last line').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editable(page, 'Kickoff')).toHaveText('Kickoff with Acme on Monday');
  await expect(page.locator('.docs-table-cell[data-cell="1:0"]')).toHaveText('ACME');
  await expect
    .poll(async () => (await saved(request, id)).content[0].content, { timeout: 15_000 })
    .toBe('Kickoff with Acme on Monday');
  expect((await saved(request, id)).title).toMatch(/^Globex notes /);
});

test('Docs: a page link that matches is left alone by Replace all', async ({ page, request }) => {
  const target = await pageWith(request, `Acme ${uid()}`, [{ id: 'x', type: 'paragraph', content: 'Target' }]);
  const id = await pageWith(request, `Links ${uid()}`, [
    { id: 'a', type: 'paragraph', content: `Acme and <a href="/docs/${target}" data-page="${target}">Acme</a>` },
    { id: 'd', type: 'paragraph', content: 'Last line' },
  ]);
  const { bar, field } = await openReplace(page, id);
  await field.fill('Initech');
  await bar.getByRole('button', { name: 'Replace all' }).click();
  await expect(page.getByTestId('docs-find-count')).toHaveText('Replaced 1');
  await expect.poll(async () => (await saved(request, id)).content[0].content, { timeout: 15_000 }).toContain('Initech and');
  expect((await saved(request, id)).content[0].content).toContain(`data-page="${target}"`);
});

test('Docs: Match case finds and replaces only what is written the same way', async ({ page, request }) => {
  const id = await pageWith(request, `Acme case ${uid()}`, BLOCKS());
  const { bar, field } = await openReplace(page, id);
  const count = page.getByTestId('docs-find-count');
  await expect(count).toHaveText('1/4');
  const toggle = bar.getByRole('button', { name: 'Match case' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  // "acme" tal cual solo está en la negrita; el título, "Acme" y "ACME" quedan afuera.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toHaveText('1/1');
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('ACME');
  await expect(count).toHaveText('1/1');
  await field.fill('Globex');
  await bar.getByRole('button', { name: 'Replace all' }).click();
  await expect(count).toHaveText('Replaced 1');
  await expect(page.locator('.docs-table-cell[data-cell="1:0"]')).toHaveText('Globex');
  await expect(editable(page, 'Kickoff')).toHaveText('Kickoff with Acme on Monday');
  await expect(editable(page, 'Send').locator('strong')).toHaveText('acme');
  await expect
    .poll(async () => JSON.stringify((await saved(request, id)).content[2].rows), { timeout: 15_000 })
    .toContain('Globex');
  await shot(page, 'match-case-1280');

  // Apagado vuelve a ignorar mayúsculas; el foco queda en el botón y Esc cierra la barra.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('acme');
  await expect(count).toHaveText('1/3');
  await bar.getByRole('textbox', { name: 'Find in page' }).press('Escape');
  await expect(bar).toBeHidden();
});

test('Docs: without edit access (locked page) Cmd+F only finds', async ({ page, request }) => {
  const id = await pageWith(request, `Locked ${uid()}`, BLOCKS());
  expect((await request.patch(`/api/docs/pages/${id}`, { data: { locked: true } })).ok()).toBeTruthy();
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Last line').click();
  await page.keyboard.press('ControlOrMeta+f');
  const bar = page.getByTestId('docs-find');
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('acme');
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/3');
  await expect(page.getByTestId('docs-find-replace-toggle')).toHaveCount(0);
  await expect(page.getByTestId('docs-find-replace')).toHaveCount(0);
});

test('Docs: the replace row fits at 390 in the five looks, light and dark', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 150_000 : 600_000);
  const id = await pageWith(request, `Phone ${uid()}`, BLOCKS());
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        const { bar } = await openReplace(page, id);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        const row = page.getByTestId('docs-find-replace');
        for (const b of [
          bar.getByRole('button', { name: 'Find and replace' }),
          bar.getByRole('button', { name: 'Match case' }),
          row.getByRole('button', { name: 'Replace', exact: true }),
          row.getByRole('button', { name: 'Replace all' }),
        ]) {
          const box = await b.boundingBox();
          expect(box).not.toBeNull();
          expect(box!.height).toBeGreaterThanOrEqual(40);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        }
        const input = await row.getByRole('textbox', { name: 'Replace with' }).boundingBox();
        expect(input!.width).toBeGreaterThanOrEqual(120);
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});
