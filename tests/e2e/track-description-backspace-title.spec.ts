import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Página del issue: con la descripción vacía, Backspace vuelve al final del título (como Linear). Con texto,
 * Backspace borra como siempre y el foco queda en la descripción.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test('Backspace en la descripción vacía vuelve al título', async ({ page, request }) => {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Back ${tag}` } }));
  const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Back title ${tag}` } }));
  await page.goto(`/en/app/track/issue/${issue.id}`);

  const title = page.getByTestId('track-issue-title');
  const desc = page.getByTestId('track-issue-description');
  await expect(title).toHaveValue(`Back title ${tag}`);

  // Con una letra: el primer Backspace la borra y el foco sigue en la descripción.
  await desc.click();
  await page.keyboard.type('x');
  await expect(desc).toContainText('x');
  await page.keyboard.press('Backspace');
  await expect(desc).toBeFocused();
  await expect(desc).not.toContainText('x');

  // Vacía: Backspace pasa al título, con el cursor al final, y el título no pierde letras.
  await page.keyboard.press('Backspace');
  await expect(title).toBeFocused();
  const caret = await title.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd, el.value.length]);
  expect(caret[0]).toBe(caret[2]);
  expect(caret[1]).toBe(caret[2]);
  await expect(title).toHaveValue(`Back title ${tag}`);

  // Seguir tipeando escribe al final del título.
  await page.keyboard.type('!');
  await expect(title).toHaveValue(`Back title ${tag}!`);
});
