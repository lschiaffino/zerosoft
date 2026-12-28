import { expect, test, type Locator } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Aspecto Retro: el texto monoespaciado chico (Courier New) se lee. Los atajos de la lista de WhatsApp Web (Lines sin
 * chat elegido, sobre el verde azulado, y la ayuda de Inbox) y el identificador de un issue de Track (ENG-4) eran de
 * trazo finísimo y, los atajos, además con opacidad: casi no se veían. Claro y oscuro, cuenta propia, datos inventados.
 */

ownWorkspace('lines-retro-mono');

const uid = () => Math.random().toString(36).slice(2, 8);

/** Contraste WCAG del texto contra el primer fondo opaco de arriba, con la opacidad del elemento aplicada al texto. */
const contrast = (el: Locator) =>
  el.evaluate((node) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 4).map(Number);
    let n: Element | null = node;
    let bg = [0, 0, 0, 0];
    while (n && (bg.length < 3 || bg[3] === 0)) {
      bg = rgb(getComputedStyle(n).backgroundColor);
      if (bg.length === 3) bg.push(1);
      n = n.parentElement;
    }
    const cs = getComputedStyle(node);
    const ink = rgb(cs.color);
    const a = Number(cs.opacity);
    const mix = [0, 1, 2].map((i) => ink[i] * a + bg[i] * (1 - a));
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const x = lum(mix);
    const y = lum(bg.slice(0, 3));
    return { ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05), weight: Number(cs.fontWeight) };
  });

async function legible(el: Locator, label: string) {
  await expect(el).toBeVisible({ timeout: 90_000 });
  const { ratio, weight } = await contrast(el);
  // Como el texto de al lado: tinta negra sobre el verde azulado de Windows 98 da 4,4:1 (antes, con la opacidad, 3,4:1).
  expect(ratio, `${label} contraste`).toBeGreaterThanOrEqual(4.2);
  expect(weight, `${label} trazo`).toBeGreaterThanOrEqual(600);
}

test('Retro: atajos de Lines e Inbox e identificadores de Track se leen en claro y en oscuro', async ({ page, request, context, baseURL }) => {
  test.setTimeout(480_000);
  // Lines con una línea conectada (sin chat elegido se ven los atajos), Inbox con su WhatsApp y un issue en Track.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Mono ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await request.post('/api/inbox/whatsapp', waLinkIp());
  const team = await request.post('/api/track/projects', { data: { name: `Mono ${uid()}` } });
  expect(team.ok(), await team.text()).toBe(true);
  const { id: teamId } = (await team.json()) as { id: string };
  const issue = await request.post(`/api/track/projects/${teamId}/issues`, { data: { title: `Mono ${uid()}` } });
  expect(issue.ok(), await issue.text()).toBe(true);
  const { identifier } = (await issue.json()) as { identifier: string };

  expect((await request.put('/api/profile/look', { data: { look: 'retro' } })).ok()).toBe(true);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);

      await test.step(`Lines ${theme}`, async () => {
        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', 'retro');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await legible(page.getByTestId('wa-shortcuts').locator('kbd').first(), `Lines ${theme}`);
      });

      await test.step(`Inbox ${theme}`, async () => {
        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await expect(async () => {
          await page.keyboard.press('?');
          await expect(page.getByTestId('wa-shortcuts')).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 90_000 });
        await legible(page.getByTestId('wa-shortcuts').locator('kbd').first(), `Inbox ${theme}`);
        await page.keyboard.press('Escape');
      });

      await test.step(`Track ${theme}`, async () => {
        await page.goto(`/en/app/track/issue/${identifier}`);
        await legible(page.getByRole('main').getByText(identifier, { exact: true }).first(), `Track ${theme}`);
      });
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
