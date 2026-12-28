import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Calls: trackers de palabras con el bot simulado (CALLS_BOT_FAKE). Se crean
 * en los ajustes, valen para una llamada que ya estaba grabada, se ven en
 * Análisis con su momento y filtran la biblioteca. En un workspace propio: los
 * trackers son del workspace y no deben cambiar lo que ven otros tests.
 */

ownWorkspace('calls-trackers');

const uid = () => Math.random().toString(36).slice(2, 8);

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function saveSettings(page: Page) {
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/calls/settings') && r.request().method() === 'PUT');
  await page.getByTestId('calls-settings-save').click();
  const res = await saved;
  expect(res.ok(), await res.text()).toBe(true);
}

test('trackers find mentions in past calls, show their moments and filter the library', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // La llamada se graba antes de que exista el tracker.
  const title = `Trackers ${uid()}`;
  const res = await page.request.post('/api/calls/calls', { data: { meetingUrl: 'https://meet.google.com/abc-defg-hij', title } });
  expect(res.ok(), await res.text()).toBe(true);
  const { call } = (await res.json()) as { call: { id: string } };

  // Sin trackers, la llamada lo dice y lleva a los ajustes.
  await page.goto(`/en/app/calls/call/${call.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('calls-tab-insights').click();
  await expect(page.getByTestId('calls-trackers').getByRole('link')).toHaveAttribute('href', /\/app\/calls\/settings#cl-trackers$/);

  // Dos trackers: uno que aparece (dos frases, con variantes) y uno que no.
  await page.goto('/en/app/calls/settings', { waitUntil: 'networkidle' });
  const settings = page.getByTestId('calls-trackers-settings');
  await settings.getByTestId('calls-tracker-add').click();
  await settings.getByTestId('calls-tracker-name').nth(0).fill('Budget');
  await settings.getByTestId('calls-tracker-terms').nth(0).fill('expensive, thousand dollar');
  await settings.getByTestId('calls-tracker-forms').nth(0).check();
  await settings.getByTestId('calls-tracker-add').click();
  await settings.getByTestId('calls-tracker-name').nth(1).fill('Security');
  await settings.getByTestId('calls-tracker-terms').nth(1).fill('security, SOC 2');
  await settings.getByTestId('calls-tracker-side').nth(1).selectOption('external');
  // Una fila vacía no se guarda.
  await settings.getByTestId('calls-tracker-add').click();
  await saveSettings(page);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(settings.getByTestId('calls-tracker-edit')).toHaveCount(2);
  await expect(settings.getByTestId('calls-tracker-name').nth(0)).toHaveValue('Budget');
  await expect(settings.getByTestId('calls-tracker-forms').nth(0)).toBeChecked();
  await expect(settings.getByTestId('calls-tracker-side').nth(1)).toHaveValue('external');

  // La llamada vieja ya muestra las menciones; un clic salta a ese momento.
  await page.goto(`/en/app/calls/call/${call.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('calls-tab-insights').click();
  const trackers = page.getByTestId('calls-tracker');
  await expect(trackers).toHaveCount(2);
  await expect(trackers.nth(0).getByTestId('calls-tracker-count')).toHaveText('2');
  await expect(trackers.nth(0).getByTestId('calls-tracker-hit')).toHaveCount(2);
  await expect(trackers.nth(1).getByTestId('calls-tracker-count')).toHaveText('0');
  await trackers.nth(0).getByTestId('calls-tracker-hit').nth(1).getByRole('button').click();
  await expect.poll(() => page.getByTestId('calls-player').evaluate((el: HTMLMediaElement) => el.currentTime)).toBeGreaterThan(1);

  // La biblioteca filtra por tracker.
  await page.goto('/en/app/calls', { waitUntil: 'networkidle' });
  const filter = page.getByTestId('calls-filter-tracker');
  const budgetId = await filter.locator('option').nth(1).getAttribute('value');
  const securityId = await filter.locator('option').nth(2).getAttribute('value');
  await filter.selectOption(budgetId!);
  await expect(page).toHaveURL(new RegExp(`tracker=${budgetId}`));
  await expect(page.getByTestId('calls-row').filter({ hasText: title })).toBeVisible();
  await page.getByTestId('calls-filter-tracker').selectOption(securityId!);
  await expect(page).toHaveURL(new RegExp(`tracker=${securityId}`));
  await expect(page.getByTestId('calls-row')).toHaveCount(0);
  // La API y el CSV usan el mismo filtro.
  const api = await page.request.get(`/api/calls/calls?tracker=${budgetId}`);
  expect(((await api.json()) as { calls: Array<{ id: string }> }).calls.map((c) => c.id)).toContain(call.id);
  const none = await page.request.get(`/api/calls/calls?tracker=trk_doesnotexist`);
  expect(((await none.json()) as { calls: unknown[] }).calls).toEqual([]);

  // Oscuro y 390 px sin scroll horizontal.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/calls/settings', { waitUntil: 'networkidle' });
  await noHorizontalScroll(page);
  await page.goto(`/en/app/calls/call/${call.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('calls-tab-insights').click();
  await expect(page.getByTestId('calls-tracker')).toHaveCount(2);
  await noHorizontalScroll(page);

  // Quitar un tracker.
  await page.goto('/en/app/calls/settings', { waitUntil: 'networkidle' });
  await settings.getByTestId('calls-tracker-remove').nth(1).click();
  await saveSettings(page);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(settings.getByTestId('calls-tracker-edit')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a tracker without words is refused with a clear error', async ({ page }) => {
  const bad = await page.request.put('/api/calls/settings', { data: { trackers: [{ name: 'Empty', terms: ['x'] }] } });
  expect(bad.status()).toBe(400);
  expect(((await bad.json()) as { error: string }).error).toBe('tracker_without_terms');
});
