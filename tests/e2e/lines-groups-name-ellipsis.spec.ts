import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines › Grupos: un nombre de grupo largo termina en "…" dentro de su columna fija, en vez de cortarse seco contra
 * el filete. El nombre completo queda en el title. En los cinco aspectos, claro y oscuro, a 1280.
 * Cuenta propia, proveedor falso, nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-gt-name');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const LONG = `Grupo de soporte con un nombre larguísimo que no entra en la columna ${uid()}`;

test('Lines › Grupos: un nombre largo termina en "…" dentro de su columna, en cada aspecto', async ({ page }) => {
  const created = await page.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await page.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await page.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await page.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const res = await page.request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: `1203637${Date.now().toString().slice(-8)}@g.us`, isGroup: true, chatName: LONG, fromMe: false, senderPhone: '15550001001', senderName: 'Ana Prueba', providerMessageId: `gn-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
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
      const name = page.getByTestId('groups-name').first();
      await expect(name).toBeVisible({ timeout: 30_000 });
      await expect(name).toHaveAttribute('title', LONG);
      const m = await name.evaluate((el) => {
        const td = el.closest('td')!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { overflow: el.scrollWidth > el.clientWidth, ellipsis: cs.textOverflow, inside: r.right <= td.right + 0.5 };
      });
      if (!m.overflow || m.ellipsis !== 'ellipsis' || !m.inside) problems.push(`${look}/${theme} ${JSON.stringify(m)}`);
    }
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
