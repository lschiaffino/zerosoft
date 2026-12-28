import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Descripción de un issue: copiar una lista numerada deja "1." y "2." en el texto plano (Chrome los sacaba:
 * "Open billing\nClick export"). Empezar a copiar desde el segundo ítem sigue en "2.". Cortar también.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test('copiar y cortar una lista de la descripción lleva sus números', async ({ page, request, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'leer el portapapeles solo en Chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `List copy ${tag}` } }));
  const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `List copy ${tag}` } }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issue/${issue.id}`);
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  const desc = page.getByTestId('track-issue-description');
  await desc.click();
  await page.keyboard.type('Steps');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. Open billing');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Click export');
  await expect(desc.locator('ol > li')).toHaveCount(2);

  // Todo: párrafo y lista, con sus números.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(clip).toBe('Steps\n\n1. Open billing\n2. Click export');

  // Desde el final del primer ítem hasta el final del segundo (lo que deja Shift+↓): sigue en 2., no en 1.
  await desc.locator('ol').evaluate((ol) => {
    const [a, b] = [...ol.querySelectorAll('li')].map((li) => li.firstChild!);
    const r = document.createRange();
    r.setStart(a, (a.textContent ?? '').length);
    r.setEnd(b, (b.textContent ?? '').length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(clip).toBe('2. Click export');

  // Cortar los dos ítems: el portapapeles los lleva numerados y la lista se va de la descripción.
  await desc.locator('ol').evaluate((ol) => {
    const r = document.createRange();
    r.setStart(ol.querySelector('li')!.firstChild!, 0);
    const last = ol.querySelectorAll('li')[1].firstChild!;
    r.setEnd(last, (last.textContent ?? '').length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await page.keyboard.press('ControlOrMeta+x');
  await expect.poll(clip).toBe('1. Open billing\n2. Click export');
  await expect(desc).not.toContainText('Open billing');
  await expect(desc).toContainText('Steps');
});
