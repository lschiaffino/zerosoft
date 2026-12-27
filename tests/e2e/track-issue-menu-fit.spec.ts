import { expect, test } from '@playwright/test';

/**
 * Track: el menú ⋯ de la página del issue muestra todas sus acciones. Tenía un tope de 300px con scroll y, con
 * Start in Crew, Archivar y Borrar al final, la última fila quedaba cortada contra el borde y las otras escondidas
 * (hallazgo de la pasada visual, 1280×860). Ahora crece hasta el espacio libre de la pantalla.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('el menú ⋯ del issue entra entero y Borrar se ve sin scrollear', async ({ page, request }) => {
  const team = (await (await request.post('/api/track/projects', { data: { name: `Menu ${uid()}` } })).json()) as { id: string };
  const res = await request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Menu fit ${uid()}` } });
  expect(res.ok(), await res.text()).toBe(true);
  const issue = (await res.json()) as { id: string };

  for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto(`/en/app/track/issues/${issue.id}`);
    await page.getByTestId('track-issue-more').click();
    const menu = page.getByRole('menu').filter({ has: page.getByTestId('track-issue-delete') });
    await expect(menu).toBeVisible();
    // Sin scroll escondido: todo lo que tiene el menú se ve.
    expect(await menu.evaluate((el) => el.scrollHeight - el.clientHeight), `scroll del menú a ${size.width}`).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('track-issue-delete')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  }
});
