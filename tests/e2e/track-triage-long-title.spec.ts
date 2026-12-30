import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Triage con un título largo: el título se corta con "…" dentro de su fila y la
 * hora ("hace 4 minutos") se sigue viendo arriba a la derecha (como Linear, que
 * arregló lo mismo en noviembre). Antes, el wrap heredado de .track-triage-item
 * hacía que la fila midiera lo que el título entero: la hora quedaba afuera y la
 * lista se podía correr de costado.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
const LONG = 'Login fails intermittently on Safari when the session cookie is refreshed during a long-running upload of multiple attachments';

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function teamWithTriage(request: APIRequestContext) {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Triage long ${uid()}` } }));
  await ok(request.patch(`/api/track/projects/${team.id}`, { data: { triageEnabled: true } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${LONG} ${uid()}`, triage: true } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Short ${uid()}`, triage: true } }));
  return team.id;
}

/** Cada fila: el título y la hora caben en la fila, y la lista no se corre de costado. */
async function expectRowsFit(page: Page) {
  const items = page.getByTestId('track-triage-item');
  await expect(items).toHaveCount(2);
  for (const item of await items.all()) {
    const when = item.locator('.track-triage-row-when');
    await expect(when).not.toBeEmpty();
    await expect(when).toBeInViewport();
  }
  const m = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('[data-testid="track-triage-list"]')!;
    const rows = [...list.querySelectorAll<HTMLElement>('[data-testid="track-triage-item"]')].map((li) => {
      const box = li.getBoundingClientRect();
      const title = li.querySelector<HTMLElement>('.track-triage-row-title')!.getBoundingClientRect();
      const when = li.querySelector<HTMLElement>('.track-triage-row-when')!.getBoundingClientRect();
      return { li: Math.round(box.right), title: Math.round(title.right), when: Math.round(when.right) };
    });
    return { rows, listOverflow: list.scrollWidth - list.clientWidth, pageOverflow: document.documentElement.scrollWidth - window.innerWidth };
  });
  for (const r of m.rows) {
    expect(r.title, JSON.stringify(m)).toBeLessThanOrEqual(r.li);
    expect(r.when, JSON.stringify(m)).toBeLessThanOrEqual(r.li);
  }
  expect(m.listOverflow, JSON.stringify(m)).toBeLessThanOrEqual(0);
  expect(m.pageOverflow, JSON.stringify(m)).toBeLessThanOrEqual(0);
}

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`Triage: un título largo se corta y la hora se ve (${vp.name})`, async ({ page, request }) => {
    const teamId = await teamWithTriage(request);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.goto(`/en/app/track/team/${teamId}?tab=triage`, { waitUntil: 'networkidle' });
    await expectRowsFit(page);
    await shot(page, `triage-long-title-${vp.name}`);
  });
}

test('Triage: un título largo cabe en los cinco aspectos (390)', async ({ page, request }) => {
  // Cinco cargas de la página: más margen que el de un recorrido.
  test.slow();
  const teamId = await teamWithTriage(request);
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
      await switchLook(page, look);
      await page.goto(`/en/app/track/team/${teamId}?tab=triage`, { waitUntil: 'networkidle' });
      await expectRowsFit(page);
      await shot(page, `triage-long-title-390-${look}`);
    }
  } finally {
    await switchLook(page, 'current');
  }
});
