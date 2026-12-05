import { expect, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track › Updates: feeds propios (los custom feeds del Pulse de Linear). Se crean con "+", eligiendo projects (o
 * equipos o iniciativas); quedan como pestaña y en la URL; se editan, se cierran con Esc y se borran con
 * confirmación. A 390 sin scroll lateral en los cinco aspectos, claro y oscuro. Cada prueba borra sus feeds (las
 * flechas de las pestañas pasan por ellos).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Borra los feeds de la cuenta demo en este workspace. */
async function clearFeeds(request: APIRequestContext) {
  const { feeds } = await ok<{ feeds: Array<{ id: string }> }>(request.get('/api/track/pulse-feeds'));
  for (const f of feeds) await request.delete(`/api/track/pulse-feeds/${f.id}`);
}

async function twoPlans(request: APIRequestContext, tag: string) {
  const a = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Feed A ${tag}`, status: 'in_progress' } }));
  const b = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Feed B ${tag}`, status: 'in_progress' } }));
  await ok(request.post(`/api/track/plans/${a.id}/updates`, { data: { health: 'on_track', body: `Alpha shipped ${tag}` } }));
  await ok(request.post(`/api/track/plans/${b.id}/updates`, { data: { health: 'at_risk', body: `Beta slipped ${tag}` } }));
  return { a, b };
}

test.beforeEach(async ({ request }) => {
  test.slow();
  await clearFeeds(request);
});

test.afterEach(async ({ request }) => {
  await clearFeeds(request);
});

test('crear, ver, editar, cerrar con Esc y borrar un feed propio', async ({ page, request }) => {
  const tag = uid();
  const { a, b } = await twoPlans(request, tag);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/track/updates', { waitUntil: 'networkidle' });

  // Alta: sin nombre o sin nada elegido no se guarda.
  await page.getByTestId('tp-pulse-new-feed').click();
  const dialog = page.getByTestId('tp-pulse-feed-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('tp-pulse-feed-name')).toBeFocused();
  const save = dialog.getByTestId('tp-pulse-feed-save');
  await expect(save).toBeDisabled();
  await dialog.getByTestId('tp-pulse-feed-name').fill(`Launch ${tag}`);
  await expect(save).toBeDisabled();
  await dialog.getByTestId('tp-pulse-feed-filter').fill(tag);
  const option = (id: string) => dialog.locator(`[data-testid="tp-pulse-feed-option"][data-id="${id}"]`);
  await expect(option(a.id)).toBeVisible();
  await option(a.id).check();
  await shot(page, 'track-pulse-feed-dialog-1280');
  await save.click();
  await expect(dialog).toBeHidden();

  // Queda como pestaña elegida, en la URL, y trae solo lo del project elegido.
  const tab = page.getByTestId('tp-pulse-feed-tab');
  await expect(tab).toHaveCount(1);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/[?&]feed=/);
  const feed = page.getByTestId('tp-pulse-feed');
  const item = (body: string) => feed.getByTestId('tp-pulse-item').filter({ hasText: body });
  await expect(item(`Alpha shipped ${tag}`)).toHaveCount(1);
  await expect(item(`Beta slipped ${tag}`)).toHaveCount(0);
  await expect(page.getByTestId('tp-pulse-feed-bar')).toBeVisible();

  // Al recargar sigue ahí.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-feed-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(item(`Alpha shipped ${tag}`)).toHaveCount(1);
  await shot(page, 'track-pulse-feed-1280');

  // Editar: suma el otro project. Esc cierra sin guardar.
  await page.getByTestId('tp-pulse-feed-edit').click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('tp-pulse-feed-name')).toHaveValue(`Launch ${tag}`);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByTestId('tp-pulse-feed-edit').click();
  await dialog.getByTestId('tp-pulse-feed-filter').fill(tag);
  await expect(option(a.id)).toBeChecked();
  await option(b.id).check();
  await dialog.getByTestId('tp-pulse-feed-save').click();
  await expect(dialog).toBeHidden();
  await expect(item(`Beta slipped ${tag}`)).toHaveCount(1);
  await expect(item(`Alpha shipped ${tag}`)).toHaveCount(1);

  // Flechas: de Para mí hacia la izquierda se llega al feed (la última pestaña).
  await page.getByTestId('tp-pulse-tab-for_me').click();
  await page.getByTestId('tp-pulse-tab-for_me').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('tp-pulse-feed-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tp-pulse-feed-tab')).toBeFocused();

  // Borrar, con confirmación: vuelve a Para mí y la pestaña se va sin recargar.
  await page.getByTestId('tp-pulse-feed-delete').click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toBeVisible();
  await confirm.getByTestId('confirm-dialog-confirm').click();
  await expect(page.getByTestId('tp-pulse-feed-tab')).toHaveCount(0);
  await expect(page.getByTestId('tp-pulse-tab-for_me')).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/[?&]feed=/);
  const { feeds } = await ok<{ feeds: unknown[] }>(request.get('/api/track/pulse-feeds'));
  expect(feeds).toEqual([]);
});

test('un feed que no existe vuelve a Para mí; 390 sin scroll lateral en los cinco aspectos, claro y oscuro', async ({ page, request }) => {
  const tag = uid();
  const { a } = await twoPlans(request, tag);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/track/updates?feed=does-not-exist', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-tab-for_me')).toHaveAttribute('aria-selected', 'true');
  await expect(page).not.toHaveURL(/[?&]feed=/);

  // Un feed con un nombre largo, a 390.
  const { feed } = await ok<{ feed: { id: string } }>(
    request.post('/api/track/pulse-feeds', { data: { name: `A feed with a long name to check the tab ${tag}`, plans: [a.id] } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/updates?feed=${feed.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-feed-tab')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tp-pulse-item').filter({ hasText: `Alpha shipped ${tag}` })).toHaveCount(1);
  // El "+" se puede tocar.
  expect((await page.getByTestId('tp-pulse-new-feed').boundingBox())!.height).toBeGreaterThanOrEqual(40);
  // El nombre largo termina en "…" dentro de la pestaña (no cortado a secas) y el nombre entero queda en el title.
  const feedTab = page.getByTestId('tp-pulse-feed-tab');
  await expect(feedTab).toHaveAttribute('title', `A feed with a long name to check the tab ${tag}`);
  const label = await feedTab.evaluate((tab) => {
    const el = tab.firstElementChild as HTMLElement;
    return { ellipsis: getComputedStyle(el).textOverflow, cut: el.scrollWidth > el.clientWidth, inside: el.getBoundingClientRect().right <= tab.getBoundingClientRect().right + 0.5 };
  });
  expect(label).toEqual({ ellipsis: 'ellipsis', cut: true, inside: true });
  // Y la pestaña elegida se ve entera en la tira (no queda tapada contra el borde).
  const seen = await feedTab.evaluate((tab) => {
    const list = tab.parentElement!.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    return r.left >= list.left - 0.5 && r.right <= list.right + 0.5;
  });
  expect(seen, 'la pestaña del feed entra en la tira').toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await noSideScroll(page)).toBe(true);
      await shot(page, `track-pulse-feed-390-${look}-${scheme}`);
    }
  }
  // El diálogo a 390: entra y se cierra con un clic afuera.
  await page.getByTestId('tp-pulse-feed-edit').click();
  const dialog = page.getByTestId('tp-pulse-feed-dialog');
  await expect(dialog).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await shot(page, 'track-pulse-feed-dialog-390');
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
});
