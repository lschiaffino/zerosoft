import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines › Grupos: el título de la columna Miembros termina en el mismo borde que los números de abajo. Antes la
 * flecha del orden (vacía, pero con su ancho) iba a la derecha del título y lo corría ~12px a la izquierda de los
 * números, en todos los aspectos. Ahora la flecha va a la izquierda del título, con y sin orden.
 * En los cinco aspectos, claro y oscuro, a 1280. Cuenta propia, proveedor falso, nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-gt-num');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

/** Borde derecho del texto del título y del número de la primera fila. */
async function edges(page: Page) {
  return page.evaluate(() => {
    const textRight = (el: Element | null) => {
      if (!el) return NaN;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
      const node = walker.nextNode();
      if (!node) return NaN;
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().right;
    };
    const th = document.querySelector('th[data-col="members"] .gr-gt-sort');
    const td = document.querySelector('td.num[data-testid="groups-cell-ro"]');
    return { head: textRight(th), cell: textRight(td) };
  });
}

test('Lines › Grupos: el título Miembros queda alineado con los números, con y sin orden, en cada aspecto', async ({ page }) => {
  const created = await page.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await page.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await page.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await page.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const res = await page.request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: `1203637${Date.now().toString().slice(-8)}@g.us`, isGroup: true, chatName: `Grupo ${uid()}`, fromMe: false, senderPhone: '15550001001', senderName: 'Ana Prueba', providerMessageId: `gn-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);

  const baseURL = test.info().project.use.baseURL as string;
  await page.setViewportSize({ width: 1280, height: 800 });
  const problems: string[] = [];
  for (const look of LOOKS) {
    expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const theme of ['light', 'dark'] as const) {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
      await page.goto('/en/app/lines/list', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(page.getByTestId('groups-cell-ro').first()).toBeVisible({ timeout: 30_000 });
      const before = await edges(page);
      if (!(Math.abs(before.head - before.cell) <= 2)) problems.push(`${look}/${theme} sin orden ${JSON.stringify(before)}`);
      // Con orden: la flecha aparece y el título no se mueve de su borde.
      const header = page.locator('th[data-col="members"]');
      await header.locator('.gr-gt-sort').click();
      await expect(header).toHaveAttribute('aria-sort', 'ascending');
      const sorted = await edges(page);
      if (!(Math.abs(sorted.head - sorted.cell) <= 2)) problems.push(`${look}/${theme} con orden ${JSON.stringify(sorted)}`);
      // La vista recuerda el orden: ascendente, descendente y sin orden, para la próxima vuelta.
      await header.locator('.gr-gt-sort').click();
      await expect(header).toHaveAttribute('aria-sort', 'descending');
      await header.locator('.gr-gt-sort').click();
      await expect(header).not.toHaveAttribute('aria-sort', /./);
    }
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
