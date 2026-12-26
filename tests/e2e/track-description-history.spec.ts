import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Issue › "…" › Description history: lista las versiones anteriores de la descripción, muestra el texto de la
 * elegida y "Restore this version" la vuelve a poner (la que había queda como una versión más). "Show changes"
 * (prendido al abrir) marca qué cambió entre la versión elegida y la descripción de hoy. Esc y el clic
 * afuera cierran. A 390 sin scroll lateral y con botones de 40px; capturas en los cinco aspectos, claro y oscuro.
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
const blocks = (text: string) => [{ type: 'text', text }];

async function seed(request: APIRequestContext, edits: number) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `History ${tag}` } }));
  const first = `First draft ${tag}: ship the export as CSV.`;
  const second = `Second draft ${tag}: ship the export as CSV and XLSX.`;
  const issue = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Export spec ${tag}`, description: edits ? blocks(first) : [] } }));
  if (edits) await ok(request.patch(`/api/track/issues/${issue.id}`, { data: { description: blocks(second) } }));
  return { tag, issue, first, second };
}

const dialog = (page: Page) => page.getByTestId('track-description-history');
const description = (page: Page) => page.getByTestId('track-issue-description');

const text = (page: Page) => dialog(page).getByTestId('track-dh-text');
const changes = (page: Page) => dialog(page).getByTestId('track-dh-changes');

/** El texto de la versión tal cual, sin las marcas de lo que cambió. */
async function plainText(page: Page) {
  await changes(page).uncheck();
  await expect(text(page)).toHaveAttribute('data-changes', 'off');
}

async function openHistory(page: Page) {
  await page.locator('.track-detail-more').click();
  await page.getByTestId('track-menu-description-history').click();
  await expect(dialog(page)).toBeVisible();
}

test.beforeEach(() => {
  test.slow();
});

test('el historial muestra la versión anterior, se cierra con Esc y afuera, y restaurar la vuelve a poner', async ({ page, request }) => {
  const s = await seed(request, 1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${s.issue.id}`, { waitUntil: 'networkidle' });
  await expect(description(page)).toContainText(s.second);

  await openHistory(page);
  await expect(dialog(page).getByRole('heading', { name: 'Description history' })).toBeVisible();
  await expect(dialog(page).getByTestId('track-dh-version')).toHaveCount(1);
  await expect(dialog(page).getByTestId('track-dh-version')).toContainText('Replaced by');
  // Abre comparando con la descripción de hoy: lo que se agregó después va marcado, y nada se quitó.
  await expect(changes(page)).toBeChecked();
  await expect(text(page)).toHaveAttribute('data-changes', 'on');
  await expect(text(page).locator('ins')).toHaveText(['Second', 'CSV and XLSX.']);
  await expect(text(page).locator('del')).toHaveText(['First', 'CSV.']);
  // La palabra quitada y su reemplazo no se leen pegadas: el segundo de cada par lleva un aire a la izquierda.
  const pairs = text(page).locator('.is-after-change');
  await expect(pairs).toHaveCount(2);
  for (const el of await pairs.all()) expect(parseFloat(await el.evaluate((n) => getComputedStyle(n).marginLeft))).toBeGreaterThan(2);
  // Es solo visual: el texto de la versión sigue igual al leerlo sin lo agregado.
  expect(await text(page).evaluate((n) => [...n.childNodes].filter((c) => c.nodeName !== 'INS').map((c) => c.textContent).join(''))).toBe(s.first);
  await expect(dialog(page).getByTestId('track-dh-legend')).toBeVisible();
  await shot(page, 'track-description-history-1280');
  // Sin "Show changes": el texto de la versión, tal cual.
  await plainText(page);
  await expect(text(page)).toHaveText(s.first);
  await expect(text(page).locator('ins, del')).toHaveCount(0);
  await expect(dialog(page).getByTestId('track-dh-legend')).toHaveCount(0);
  await changes(page).check();
  await expect(text(page).locator('ins').first()).toBeVisible();

  // Esc cierra sin tocar nada.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(description(page)).toContainText(s.second);

  // Clic afuera (en el telón) también.
  await openHistory(page);
  await page.mouse.click(8, 8);
  await expect(dialog(page)).toBeHidden();

  // Restaurar: la descripción vuelve al primer texto y queda al recargar.
  await openHistory(page);
  await page.getByTestId('track-dh-restore').click();
  await expect(dialog(page)).toBeHidden();
  await expect(description(page)).toContainText(s.first);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(description(page)).toContainText(s.first);

  // El texto que había (el segundo) quedó como la versión más reciente: nada se perdió.
  await openHistory(page);
  await expect(dialog(page).getByTestId('track-dh-version')).toHaveCount(2);
  await plainText(page);
  await expect(text(page)).toHaveText(s.second);
  await dialog(page).getByTestId('track-dh-version').nth(1).click();
  await expect(text(page)).toHaveText(s.first);
  // La versión más vieja es el texto que se restauró: igual a la descripción de hoy, lo dice y no marca nada.
  await changes(page).check();
  await expect(dialog(page).getByTestId('track-dh-same')).toBeVisible();
  await expect(text(page).locator('ins, del')).toHaveCount(0);
  await expect(text(page)).toHaveText(s.first);
  await page.getByTestId('track-dh-close').click();
  await expect(dialog(page)).toBeHidden();
});

test('un issue sin cambios en la descripción lo dice y no ofrece restaurar', async ({ page, request }) => {
  const s = await seed(request, 0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${s.issue.id}`, { waitUntil: 'networkidle' });
  await openHistory(page);
  await expect(dialog(page).getByTestId('track-dh-empty')).toBeVisible();
  await expect(page.getByTestId('track-dh-restore')).toHaveCount(0);
});

test('historial a 390 sin scroll lateral, botones de 40px y en los cinco aspectos', async ({ page, request }) => {
  const s = await seed(request, 1);
  for (const [size, label] of [
    [PHONE, '390'],
    [{ width: 1280, height: 800 }, '1280'],
  ] as const) {
    await page.setViewportSize(size);
    await page.goto(`/en/app/track/issues/${s.issue.id}`, { waitUntil: 'networkidle' });
    await openHistory(page);
    await expect(text(page).locator('ins').first()).toBeVisible();
    await expect(text(page).locator('del').first()).toBeVisible();
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
    if (label === '390') {
      for (const id of ['track-dh-version', 'track-dh-close', 'track-dh-restore']) {
        expect((await page.getByTestId(id).first().boundingBox())!.height, id).toBeGreaterThanOrEqual(40);
      }
      // La casilla de "Show changes" se toca por su etiqueta.
      expect((await dialog(page).locator('.track-dh-toggle').boundingBox())!.height, 'show changes').toBeGreaterThanOrEqual(40);
    }
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        await shot(page, `track-description-history-${label}-${look}-${scheme}`);
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  }
});
