import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

type Block = { id: string; type: string; content: string; indent?: number; collapsed?: boolean; toggle?: boolean; level?: number };

async function pageWith(request: APIRequestContext, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Toggles ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}

async function collapsedIds(request: APIRequestContext, id: string): Promise<string[]> {
  const page = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  return page.content.filter((b) => b.collapsed).map((b) => b.id);
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });
// Como el editor: ⌘⌥T en Mac, Ctrl+Alt+T en el resto.
const shortcut = process.platform === 'darwin' ? 'Meta+Alt+t' : 'Control+Alt+t';

// Un toggle abierto, uno cerrado y un heading con toggle adentro: hay que abrir todos.
const blocks = (): Block[] => [
  { id: 'intro', type: 'paragraph', content: 'Intro text' },
  { id: 't1', type: 'toggle', content: 'First toggle' },
  { id: 'c1', type: 'paragraph', content: 'Inside first', indent: 1 },
  { id: 't2', type: 'toggle', content: 'Second toggle', collapsed: true },
  { id: 'h', type: 'heading', level: 2, toggle: true, content: 'Nested heading', indent: 1, collapsed: true },
  { id: 'c2', type: 'paragraph', content: 'Deep inside', indent: 2 },
  { id: 'end', type: 'paragraph', content: 'Last line' },
];

async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Page options' }).click();
  return page.getByRole('menu', { name: 'Page options' });
}

test('Docs: expand and collapse all toggles from the page menu and with the shortcut, saved', async ({ request, page }) => {
  const doc = await pageWith(request, blocks());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect(editable(page, 'Deep inside')).toBeHidden();

  // 1. Menu: one toggle is closed, so it offers to expand them all, nested ones too.
  let menu = await openMenu(page);
  const item = menu.getByTestId('docs-all-toggles');
  await expect(item).toHaveText(/Expand all toggles/);
  await item.click();
  await expect(menu).toBeHidden();
  await expect(editable(page, 'Deep inside')).toBeVisible();
  await expect(editable(page, 'Inside first')).toBeVisible();
  await expect.poll(() => collapsedIds(request, doc.id), { timeout: 30_000 }).toEqual([]);

  // 2. All open: the menu now collapses; the shortcut does the same from the keyboard.
  menu = await openMenu(page);
  await expect(menu.getByTestId('docs-all-toggles')).toHaveText(/Collapse all toggles/);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // The caret is inside a toggle that closes: it moves to the outer toggle instead of getting lost.
  await editable(page, 'Deep inside').click();
  await page.keyboard.press(shortcut);
  await expect(editable(page, 'Inside first')).toBeHidden();
  await expect(editable(page, 'Deep inside')).toBeHidden();
  await expect(editable(page, 'Second toggle')).toBeFocused();
  await expect.poll(() => collapsedIds(request, doc.id), { timeout: 30_000 }).toEqual(['t1', 't2', 'h']);

  // 3. Shortcut again: everything opens, and it survives a reload.
  await page.keyboard.press(shortcut);
  await expect(editable(page, 'Deep inside')).toBeVisible();
  await expect.poll(() => collapsedIds(request, doc.id), { timeout: 30_000 }).toEqual([]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(editable(page, 'Deep inside')).toBeVisible();
});

test('Docs: no toggle item on a page without toggles', async ({ request, page }) => {
  const doc = await pageWith(request, [
    { id: 'p', type: 'paragraph', content: 'Only text' },
    { id: 'h', type: 'heading', level: 2, content: 'Plain heading' },
  ]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const menu = await openMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
  await expect(menu.getByTestId('docs-all-toggles')).toHaveCount(0);
  // The shortcut does nothing either (and nothing breaks).
  await page.keyboard.press('Escape');
  await editable(page, 'Only text').click();
  await page.keyboard.press(shortcut);
  await expect(editable(page, 'Only text')).toBeFocused();
});

test('Docs: the toggles item at 390 px in the five looks, light and dark, without sideways scroll', async ({ request, page }) => {
  const doc = await pageWith(request, blocks());
  const dir = process.env.SHOTS_DIR;
  try {
    for (const [i, look] of LOOKS.entries()) {
      const scheme = i % 2 ? 'dark' : 'light';
      await page.emulateMedia({ colorScheme: scheme });
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const menu = await openMenu(page);
        const item = menu.getByTestId('docs-all-toggles');
        await expect(item).toBeVisible();
        const box = await item.boundingBox();
        expect(box && box.x >= 0 && box.x + box.width <= width).toBeTruthy();
        // The label and the shortcut hint don't run into each other.
        const label = await item.evaluate((el) => ({ fits: el.scrollWidth <= el.clientWidth + 1 }));
        expect(label.fits).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        if (dir) await page.screenshot({ path: `${dir}/all-toggles-${look}-${scheme}-${width}.png` });
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
    }
    // The longest labels (es, pt) stay on one line in the 240px menu at 390, in the default look.
    expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [locale, label] of [['es', 'Abrir los desplegables'], ['pt', 'Abrir os recolhíveis']] as const) {
      await page.goto(`/${locale}/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
      await page.locator('.docs-action-menu-wrap > button').click();
      const item = page.getByTestId('docs-all-toggles');
      await expect(item).toHaveText(label);
      const lines = await item.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set(Array.from(r.getClientRects()).map((x) => Math.round(x.top))).size;
      });
      expect(lines).toBe(1);
      await page.keyboard.press('Escape');
    }
  } finally {
    expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  }
});
