import { expect, test, type Page } from '@playwright/test';

/**
 * Calls: borrador del email de seguimiento con el bot simulado
 * (CALLS_BOT_FAKE) y la IA simulada (CALLS_AI_FAKE). Abrir el borrador desde
 * la llamada, editarlo, cambiar el estilo, sumar el link público y abrirlo en
 * el correo (mailto:); a 390 px y en oscuro sin scroll horizontal.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function newCall(page: Page): Promise<string> {
  const res = await page.request.post('/api/calls/calls', { data: { meetingUrl: 'https://meet.google.com/abc-defg-hij', title: `Follow-up ${uid()}` } });
  expect(res.ok()).toBe(true);
  const { call } = (await res.json()) as { call: { id: string } };
  return call.id;
}

test('draft the follow-up email, edit it, add the recording link and open it in email', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const id = await newCall(page);
  await page.goto(`/en/app/calls/call/${id}`, { waitUntil: 'networkidle' });

  await page.getByTestId('calls-followup-open-dialog').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('calls-followup')).toBeVisible();
  const body = dialog.getByTestId('calls-followup-body');
  await expect(body).not.toHaveValue('');
  await expect(dialog.getByTestId('calls-followup-subject')).not.toHaveValue('');
  // Sin link público, el borrador no trae la grabación.
  expect(await body.inputValue()).not.toContain('/call/');
  const recap = await body.inputValue();

  // Estilo corto: un borrador más breve.
  await dialog.getByTestId('calls-followup-style').selectOption('short');
  await dialog.getByTestId('calls-followup-generate').click();
  await expect(dialog.getByTestId('calls-followup-loading')).toHaveCount(0);
  await expect.poll(async () => (await body.inputValue()).length).toBeLessThan(recap.length);

  // Lo editado y los destinatarios viajan en el mailto:.
  await dialog.getByTestId('calls-followup-to').fill('ana@prospect.example');
  await dialog.getByTestId('calls-followup-subject').fill('Proposal next week');
  const href = await dialog.getByTestId('calls-followup-open').getAttribute('href');
  expect(href).toMatch(/^mailto:ana%40prospect\.example\?subject=Proposal%20next%20week&body=/);

  // Esc cierra.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Con el link público prendido, el borrador nuevo trae la grabación.
  await page.getByTestId('calls-share').click();
  await page.getByTestId('calls-share-toggle').click();
  await expect(page.getByTestId('calls-share-toggle')).toBeChecked();
  const shareUrl = await page.getByTestId('calls-share-url').inputValue();
  await page.keyboard.press('Escape');
  await page.getByTestId('calls-followup-open-dialog').click();
  await dialog.getByTestId('calls-followup-generate').click();
  await expect.poll(() => body.inputValue()).toContain(new URL(shareUrl).pathname);
  // Lo que se escribió a mano en Para se respeta.
  await expect(dialog.getByTestId('calls-followup-to')).toHaveValue('ana@prospect.example');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalScroll(page);
  await expect(dialog.getByTestId('calls-followup-open')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the follow-up draft is only for the call workspace and checks its input', async ({ page, browser, baseURL }) => {
  const id = await newCall(page);
  // Otra persona, en su propio workspace (cookie de identidad de e2e): la llamada no existe para ella.
  const other = await browser.newContext({
    baseURL,
    storageState: { cookies: [{ name: 'zs_e2e_as', value: `followup-${uid()}@own-e2e.test`, domain: 'localhost', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [] },
  });
  const res = await other.request.post(`/api/calls/calls/${id}/followup`, { data: {} });
  expect([401, 404]).toContain(res.status());
  await other.close();
  const bad = await page.request.post(`/api/calls/calls/${id}/followup`, { data: { style: 'poem' } });
  expect(bad.status()).toBe(400);
  const ok = await page.request.post(`/api/calls/calls/${id}/followup`, { data: { style: 'short', locale: 'es' } });
  expect(ok.ok()).toBe(true);
  const { draft } = (await ok.json()) as { draft: { subject: string; body: string; to: string[] } };
  expect(draft.to).toEqual([]);
  expect(draft.subject.length).toBeGreaterThan(0);
});
