import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › Presentar, como Notion: la portada con el ícono y el título, y una diapositiva por cada tramo entre
 * divisores de primer nivel. Flechas, Inicio/Fin y Esc; el foco vuelve al botón •••. ⌘⌥P / Ctrl+Alt+P también
 * abre. Quien solo puede leer la página también presenta. En el teléfono se pasa con los botones (≥40px) y no
 * hay scroll de costado en ningún aspecto. Workspace propio: el recorrido por aspectos cambia el de la cuenta.
 */

ownWorkspace('docs-present');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-present-${name}.png` });
}

type Block = { id: string; type: string; content: string; [k: string]: unknown };

const BLOCKS = (link: string): Block[] => [
  { id: 'h', type: 'heading', level: 1, content: 'Agenda' },
  { id: 'a', type: 'paragraph', content: 'What we shipped' },
  { id: 'd1', type: 'divider', content: '' },
  { id: 'b', type: 'paragraph', content: `Numbers are in <a href="${link}">the report</a>` },
  { id: 't', type: 'toggle', content: 'Details' },
  { id: 'tin', type: 'divider', content: '', indent: 1 },
  { id: 'd2', type: 'divider', content: '' },
  { id: 'e', type: 'paragraph', content: '' },
  { id: 'd3', type: 'divider', content: '' },
  { id: 'c', type: 'paragraph', content: 'Questions' },
];

async function pageWith(request: APIRequestContext, title: string) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  const saved = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: BLOCKS('https://example.com/report') } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { icon: '🚀' } })).ok()).toBe(true);
  return doc.id;
}

test('Docs: present a page from the page menu, step through the slides and exit with Esc', async ({ page, request }) => {
  const title = `Weekly review ${uid()}`;
  const id = await pageWith(request, title);
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });

  const more = page.getByRole('button', { name: 'Page options' });
  await more.click();
  await page.getByTestId('docs-present-open').click();
  const deck = page.getByTestId('docs-present');
  await expect(deck).toBeVisible();
  await expect(deck).toBeFocused();
  const count = page.getByTestId('docs-present-count');

  // Portada + 3 diapositivas: el divisor adentro del toggle no parte y el tramo vacío no cuenta.
  await expect(count).toContainText('1 / 4');
  await expect(deck.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(deck.getByRole('button', { name: 'Previous slide' })).toBeDisabled();
  await shot(page, 'cover-1280');

  await page.keyboard.press('ArrowRight');
  await expect(count).toContainText('2 / 4');
  await expect(deck.getByRole('heading', { name: 'Agenda' })).toBeVisible();
  await expect(deck).not.toContainText('Numbers are in');

  await page.keyboard.press('Space');
  await expect(count).toContainText('3 / 4');
  await expect(deck.getByRole('link', { name: 'the report' })).toHaveAttribute('href', 'https://example.com/report');
  await expect(deck).toContainText('Details');
  await shot(page, 'slide-1280');

  await page.keyboard.press('End');
  await expect(count).toContainText('4 / 4');
  await expect(deck).toContainText('Questions');
  await expect(deck.getByRole('button', { name: 'Next slide' })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(count).toContainText('4 / 4');

  await page.keyboard.press('Home');
  await expect(count).toContainText('1 / 4');

  await page.keyboard.press('Escape');
  await expect(deck).toBeHidden();
  await expect(more).toBeFocused();

  // El atajo abre desde la página; presentar no cambia nada de lo guardado.
  await page.keyboard.press('ControlOrMeta+Alt+KeyP');
  await expect(deck).toBeVisible();
  await deck.getByRole('button', { name: 'Stop presenting' }).click();
  await expect(deck).toBeHidden();
  const saved = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  expect(saved.content.map((b) => b.id)).toEqual(BLOCKS('').map((b) => b.id));
});

test('Docs: Present from here in the block menu opens the slide that holds the block', async ({ page, request }) => {
  const id = await pageWith(request, `From here ${uid()}`);
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  // El toggle (bloque 4) está en la tercera diapositiva de cuatro.
  await page.locator('.docs-blocks .docs-editable', { hasText: 'Details' }).hover();
  await page.locator('.docs-block-outer[data-bi="4"] .docs-block-grip').click();
  await page.locator('.docs-block-menu').getByTestId('docs-bmenu-present').click();
  const deck = page.getByTestId('docs-present');
  await expect(deck).toBeVisible();
  await expect(page.getByTestId('docs-present-count')).toContainText('3 / 4');
  await expect(deck.getByRole('link', { name: 'the report' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('docs-present-count')).toContainText('2 / 4');
  await page.keyboard.press('Escape');
  await expect(deck).toBeHidden();

  // El menú de la página sigue arrancando en la portada.
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByTestId('docs-present-open').click();
  await expect(page.getByTestId('docs-present-count')).toContainText('1 / 4');
});

test('Docs: a database slide presented from the editor keeps its person column with names', async ({ page, request }) => {
  const { rows: members } = (await (await request.get('/api/docs/members')).json()) as { rows: Array<{ id: string; name?: string | null; email: string }> };
  const me = members[0];
  const name = me.name?.trim() || me.email;
  const T = '2026-01-01T00:00:00.000Z';
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `People ${uid()}` } })).json()) as { id: string };
  const saved = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      content: [
        {
          id: 'db',
          type: 'database',
          content: '',
          db: {
            title: 'Tasks',
            properties: [
              { id: 'n', name: 'Name', type: 'title' },
              { id: 'who', name: 'Owner', type: 'person' },
            ],
            rows: [{ id: 'r1', values: { n: 'Write the plan', who: [me.id] }, created_at: T, updated_at: T }],
            views: [{ id: 'v', name: '', type: 'table' }],
          },
        },
      ],
    },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByTestId('docs-present-open').click();
  const deck = page.getByTestId('docs-present');
  await expect(deck).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('docs-present-count')).toContainText('2 / 2');
  const table = deck.getByTestId('docs-database-readonly');
  await expect(table).toContainText('Write the plan');
  // Antes la columna de personas desaparecía de la diapositiva (el editor no pasaba los nombres).
  await expect(table).toContainText('Owner');
  await expect(table).toContainText(name);
  await shot(page, 'people-1280');
});

test('Docs: someone with view access can present the page too', async ({ browser, request }) => {
  const title = `Shared deck ${uid()}`;
  const id = await pageWith(request, title);
  const email = `present-${uid()}@darwin-e2e.io`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  try {
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const visit = await ctx.newPage();
    await visit.goto('/en/app/docs', { waitUntil: 'domcontentloaded' });
    const db = e2eDb();
    try {
      await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
    } finally {
      db.close();
    }
    const share = await request.post(`/api/docs/pages/${id}/share`, { data: { kind: 'user', email, role: 'view' } });
    expect(share.status(), await share.text()).toBe(201);

    await visit.goto(`/en/app/docs/${id}`, { waitUntil: 'domcontentloaded' });
    await expect(visit.locator('.docs-readonly-body')).toContainText('What we shipped');
    const open = visit.getByTestId('docs-present-open');
    await open.click();
    const deck = visit.getByTestId('docs-present');
    await expect(deck.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await deck.getByRole('button', { name: 'Next slide' }).click();
    await expect(visit.getByTestId('docs-present-count')).toContainText('2 / 4');
    await expect(deck.getByRole('heading', { name: 'Agenda' })).toBeVisible();
    await visit.keyboard.press('Escape');
    await expect(deck).toBeHidden();
    await expect(open).toBeFocused();
  } finally {
    await ctx.close();
  }
});

test('Docs: the presentation fits at 390 in the five looks, light and dark', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 150_000 : 600_000);
  const id = await pageWith(request, `Phone deck with a long title to wrap ${uid()}`);
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await page.getByRole('button', { name: 'Page options' }).click();
        await page.getByTestId('docs-present-open').click();
        const deck = page.getByTestId('docs-present');
        await expect(deck).toBeVisible();
        const next = deck.getByRole('button', { name: 'Next slide' });
        await next.click();
        await next.click();
        await expect(page.getByTestId('docs-present-count')).toContainText('3 / 4');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        for (const name of ['Previous slide', 'Next slide', 'Stop presenting']) {
          const box = await deck.getByRole('button', { name }).boundingBox();
          expect(box).not.toBeNull();
          expect(box!.height).toBeGreaterThanOrEqual(40);
          expect(box!.width).toBeGreaterThanOrEqual(40);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        }
        const link = await deck.getByRole('link', { name: 'the report' }).boundingBox();
        expect(link!.x + link!.width).toBeLessThanOrEqual(390);
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
        await deck.getByRole('button', { name: 'Stop presenting' }).click();
        await expect(deck).toBeHidden();
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});
