import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number };

async function pageWith(request: APIRequestContext, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Paste over ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}

async function texts(request: APIRequestContext, id: string): Promise<string[]> {
  const page = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  return page.content.map((b) => `${b.type}:${b.content}`);
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });

/** Pegado sintético sobre lo que tenga el foco (el contenedor de bloques cuando hay selección). */
async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate((d) => {
    const dt = new DataTransfer();
    for (const [type, value] of Object.entries(d)) dt.setData(type, value);
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, data);
}

const start = (): Block[] => [
  { id: 'a', type: 'paragraph', content: 'Keep above' },
  { id: 'b', type: 'paragraph', content: 'Old one' },
  { id: 'c', type: 'paragraph', content: 'Old two' },
  { id: 'd', type: 'paragraph', content: 'Keep below' },
];

test('Docs: pasting with blocks selected replaces them, and the caret ends after the paste', async ({ request, page }) => {
  const doc = await pageWith(request, start());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  // Before this change the paste did nothing: the selection stayed and the page didn't change.
  await editable(page, 'Old one').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.docs-block-outer.is-selected')).toHaveCount(2);
  await expect(page.locator('.docs-blocks')).toBeFocused();

  await paste(page, { 'text/plain': '## New title\n\n- first\n- second' });
  await expect
    .poll(() => texts(request, doc.id), { timeout: 30_000 })
    .toEqual(['paragraph:Keep above', 'heading:New title', 'bulleted_list_item:first', 'bulleted_list_item:second', 'paragraph:Keep below']);
  await expect(page.locator('.docs-block-outer.is-selected')).toHaveCount(0);
  await expect(editable(page, 'second')).toBeFocused();

  // Typing goes on right after what was pasted.
  await page.keyboard.type('!');
  await expect.poll(() => texts(request, doc.id), { timeout: 30_000 }).toContain('bulleted_list_item:second!');
});

test('Docs: one line of text over a selection becomes one paragraph; files leave the selection alone', async ({ request, page }) => {
  const doc = await pageWith(request, start());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Old one').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.docs-block-outer.is-selected')).toHaveCount(2);

  // A pasted image (no text) doesn't replace the selected blocks.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' }));
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.docs-block-outer.is-selected')).toHaveCount(2);

  await paste(page, { 'text/html': '<b>Bold</b> line', 'text/plain': 'Bold line' });
  const flat = async () => (await texts(request, doc.id)).map((s) => s.replace(/<[^>]+>/g, ''));
  await expect.poll(flat, { timeout: 30_000 }).toEqual(['paragraph:Keep above', 'paragraph:Bold line', 'paragraph:Keep below']);
  // The bold survives, as in a normal paste.
  expect((await texts(request, doc.id))[1]).toMatch(/<(b|strong)>Bold<\/(b|strong)>/);
  await expect(editable(page, 'Bold line')).toBeFocused();
});

test('Docs: paste over a selection at 390 in dark, without sideways scroll', async ({ request, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const doc = await pageWith(request, start());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Old two').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.docs-block-outer.is-selected')).toHaveCount(1);
  await paste(page, { 'text/plain': 'Phone paste' });
  await expect
    .poll(() => texts(request, doc.id), { timeout: 30_000 })
    .toEqual(['paragraph:Keep above', 'paragraph:Old one', 'paragraph:Phone paste', 'paragraph:Keep below']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const dir = process.env.SHOTS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/paste-over-selection-dark-390.png` });
});
