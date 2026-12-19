import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * CRM: las listas de tickets y de reuniones también piden la vista entera por mail cuando "Exportar la
 * vista" llega al tope de 10.000 (lib/crm-export-jobs.ts con su export propio). Llegar de verdad a
 * 10.000 filas no entra en un e2e: el tope de la descarga directa se simula interceptando sus headers;
 * el pedido por mail y su archivo son reales. A 1280 claro y 390 oscuro, sin scroll lateral, y el aviso
 * en los cinco aspectos, claro y oscuro. Workspace propio: lo que cuenta el archivo no depende de
 * otros archivos. Datos inventados.
 */
ownWorkspace('crm-export-jobs-tm');
test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 30_000 };

async function seedTickets(request: APIRequestContext, tag: string) {
  for (const [name, priority] of [
    [`Urgent ${tag}`, 'urgent'],
    [`Calm ${tag}`, 'low'],
  ] as const) {
    const res = await request.post('/api/crm/tickets', { data: { name, priority } });
    expect(res.status(), await res.text()).toBe(201);
  }
}

async function seedMeeting(request: APIRequestContext, tag: string) {
  const res = await request.post('/api/crm/activities', { data: { type: 'meeting', subject: `Review ${tag}`, dueAt: '2030-03-04 15:00', durationMin: 30 } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

/** La descarga directa "pasa el tope": la vista dice tener 25.000 y el archivo trae lo que trae. */
async function fakeCap(page: Page, pattern: string) {
  await page.route(pattern, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'x-export-total': '25000', 'x-export-cap': '3' } });
  });
}

/** Pide la vista por mail desde el aviso y sigue el pedido en CRM › Exports hasta bajar el archivo. */
async function mailAndDownload(page: Page, request: APIRequestContext, viewport: { width: number }, shot: string): Promise<string> {
  const notice = page.getByTestId('export-view-notice');
  await expect(notice).toBeVisible();
  const mail = notice.getByTestId('export-view-mail');
  await expect(mail).toBeVisible();
  const box = (await notice.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  await noSideScroll(page);
  await page.screenshot({ path: test.info().outputPath(`${shot}-notice.png`) });

  const posted = page.waitForResponse((r) => r.url().includes('/api/crm/export/jobs') && r.request().method() === 'POST');
  await mail.click();
  const res = await posted;
  expect(res.status()).toBe(201);
  const job = ((await res.json()) as { job: { id: string; status: string } }).job;
  await expect(notice.getByTestId('export-view-jobs')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(notice).toHaveCount(0);

  await page.goto(`/en/app/crm/exports?job=${job.id}`, { waitUntil: 'networkidle' });
  const row = page.locator(`[data-testid="crm-export-row"][data-job="${job.id}"]`);
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(row).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  await noSideScroll(page);
  await page.screenshot({ path: test.info().outputPath(`${shot}-exports.png`) });
  const href = (await row.getByTestId('crm-export-download').getAttribute('href'))!;
  const file = await request.get(href);
  expect(file.ok()).toBeTruthy();
  return (await file.body()).toString('utf8').replace(/^﻿/, '');
}

for (const [name, viewport, colorScheme] of [
  ['1280 claro', DESKTOP, 'light'],
  ['390 oscuro', PHONE, 'dark'],
] as const) {
  test.describe(`tickets y reuniones por mail a ${name}`, () => {
    test.use({ viewport, colorScheme });

    test('tickets: la vista filtrada llega entera por mail con las columnas de la tabla', async ({ page, request }) => {
      const tag = uid();
      await seedTickets(request, tag);
      await page.goto(`/en/app/crm/tickets?sv=all&m=1&priority=urgent&q=${tag}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('ticket-row')).toHaveCount(1, NAV);
      await fakeCap(page, '**/api/crm/tickets/export?**');
      await page.getByTestId('export-view').click();
      const download = page.waitForEvent('download');
      await page.getByTestId('export-view-csv').click();
      await download;
      const text = await mailAndDownload(page, request, viewport, `tickets-${colorScheme}-${viewport.width}`);
      expect(text).toContain(`Urgent ${tag}`);
      expect(text).not.toContain(`Calm ${tag}`);
    });

    test('reuniones: la vista llega entera por mail en CSV', async ({ page, request }) => {
      const tag = uid();
      await seedMeeting(request, tag);
      await page.goto('/en/app/crm/meetings?range=all', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('meeting-row').first()).toBeVisible(NAV);
      await fakeCap(page, '**/api/crm/meetings/export?**');
      const download = page.waitForEvent('download');
      await page.getByTestId('export-view').click();
      await download;
      const text = await mailAndDownload(page, request, viewport, `meetings-${colorScheme}-${viewport.width}`);
      expect(text.split(/\r\n/)[0]).toContain('subject');
      expect(text).toContain(`Review ${tag}`);
    });
  });
}

test('el aviso con el pedido por mail se lee en los cinco aspectos, claro y oscuro', async ({ page, request, context }) => {
  await page.setViewportSize(DESKTOP);
  const tag = uid();
  await seedTickets(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(context, baseURL, theme);
        await page.goto(`/en/app/crm/tickets?sv=all&m=1&q=${tag}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await fakeCap(page, '**/api/crm/tickets/export?**');
        await page.getByTestId('export-view').click();
        const download = page.waitForEvent('download');
        await page.getByTestId('export-view-csv').click();
        await download;
        const notice = page.getByTestId('export-view-notice');
        await expect(notice.getByTestId('export-view-mail')).toBeVisible();
        const colors = await notice.evaluate((el) => {
          let node: Element | null = el;
          let bg = 'rgba(0, 0, 0, 0)';
          while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
            bg = getComputedStyle(node).backgroundColor;
            node = node.parentElement;
          }
          return { ink: getComputedStyle(el).color, bg };
        });
        expect(colors.ink, `${look} ${theme}`).not.toBe(colors.bg);
        await noSideScroll(page);
        await page.screenshot({ path: test.info().outputPath(`notice-${look}-${theme}.png`) });
        await page.keyboard.press('Escape');
        await expect(notice).toHaveCount(0);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
