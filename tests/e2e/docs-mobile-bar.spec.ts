import { expect, test } from '@playwright/test';

/**
 * Docs en el teléfono (390px): los botones de la barra de la página miden 40px
 * para el dedo, Comentarios va como ícono (sigue llamándose "Comments" para los
 * lectores de pantalla) y el título de la barra no queda en tres letras. En
 * escritorio Comentarios sigue con la palabra a la vista.
 */

const uid = () => Math.random().toString(36).slice(2, 6);

test('Docs: la barra de la página en el teléfono tiene botones de 40px y deja ver el título', async ({ page, request }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Quarterly planning notes ${uid()}` } })).json()) as { id: string };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const actions = page.locator('.docs-page-actions');
  const comments = page.getByTestId('docs-comments-toggle');
  await expect(comments).toBeVisible();
  await expect(comments).toHaveAccessibleName(/Comments/);
  await expect(comments.locator('.docs-top-icon')).toBeVisible();

  const boxes = await actions.locator('button:visible').evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { name: el.getAttribute('aria-label') ?? el.textContent?.trim(), w: r.width, h: r.height };
  }));
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const b of boxes) {
    expect(b.h, `${b.name} height`).toBeGreaterThanOrEqual(40);
    expect(b.w, `${b.name} width`).toBeGreaterThanOrEqual(40);
  }
  // El título de la barra tiene lugar para leerse.
  expect((await page.locator('.docs-breadcrumb-current').boundingBox())!.width).toBeGreaterThan(110);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Abre y cierra los comentarios igual que antes.
  await comments.click();
  await expect(comments).toHaveAttribute('aria-pressed', 'true');

  // Escritorio: la palabra a la vista, sin ícono.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(comments.locator('.docs-top-label')).toBeVisible();
  await expect(comments.locator('.docs-top-icon')).toBeHidden();
});
