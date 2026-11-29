import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Marcar un duplicado pasa sus vínculos de afuera (acá un ticket de Zendesk) al
 * original, como Linear: el original lo lista en Links y el resumen lo cuenta;
 * ⌘Z lo devuelve. A 390 sin scroll lateral; capturas en los cinco aspectos.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string; title: string };

async function seed(request: APIRequestContext) {
  const tag = uid();
  const ticket = String(100000 + Math.floor(Math.random() * 800000));
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `DupL ${tag}` } }));
  const original = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Checkout times out ${tag}` } }));
  const dup = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Payment page hangs ${tag}` } }));
  await ok(request.post(`/api/track/issues/${dup.id}/links`, { data: { url: `https://acme.zendesk.com/agent/tickets/${ticket}` } }));
  return { tag, ticket, team: team.id, original, dup };
}

const linksOf = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`/api/track/issues/${id}/links`)).json()) as { refs: Array<{ provider: string; externalId: string }> }).refs;

async function markFromMenu(page: Page, original: Issue) {
  await page.locator('.track-detail-more').click();
  await page.getByTestId('track-menu-duplicate').click();
  const palette = page.locator('.cmdk');
  await page.locator('.cmdk-input').fill(original.title);
  await palette.getByRole('option', { name: new RegExp(original.identifier) }).click();
  await expect(palette).toBeHidden();
  await expect(page.getByTestId('track-duplicate-banner')).toBeVisible();
}

test.beforeEach(() => {
  test.slow();
});

test('el ticket de Zendesk del duplicado pasa al original y ⌘Z lo devuelve', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${s.dup.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-issue-link')).toHaveCount(1);
  await markFromMenu(page, s.original);
  await expect.poll(async () => (await linksOf(request, s.original.id)).map((r) => r.externalId)).toEqual([s.ticket]);
  expect(await linksOf(request, s.dup.id)).toEqual([]);
  // El panel de Links del duplicado se pone al día (sin el ticket).
  await expect(page.getByTestId('track-issue-link')).toHaveCount(0);

  // ⌘Z: el ticket vuelve al duplicado.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('track-duplicate-banner')).toHaveCount(0);
  await expect.poll(async () => (await linksOf(request, s.dup.id)).map((r) => r.externalId)).toEqual([s.ticket]);
  expect(await linksOf(request, s.original.id)).toEqual([]);
  await expect(page.getByTestId('track-issue-link')).toHaveCount(1);

  // Marcar de nuevo y mirar el original: Links tiene el ticket y el resumen lo cuenta.
  await page.reload({ waitUntil: 'networkidle' });
  await markFromMenu(page, s.original);
  await page.getByTestId('track-duplicate-original').click();
  await expect(page).toHaveURL(new RegExp(s.original.identifier));
  await expect(page.getByTestId('track-issue-link')).toHaveCount(1);
  await expect(page.getByTestId('track-dup-summary')).toHaveAttribute('data-links', '1');
  await shot(page, 'track-duplicate-links-original-1280');
});

test('390: el original con el vínculo pasado, sin scroll lateral, en los cinco aspectos', async ({ browser, request, baseURL }) => {
  const s = await seed(request);
  await ok(request.post(`/api/track/issues/${s.dup.id}/duplicate-of`, { data: { originalId: s.original.id } }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-dup-summary')).toHaveAttribute('data-links', '1');
    await expect(page.getByTestId('track-issue-link')).toHaveCount(1);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await shot(page, `track-duplicate-links-390-${look}-${scheme}`);
      }
    }
  } finally {
    await ctx.close();
  }
});
