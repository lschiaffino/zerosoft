import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * CRM Dashboards: "Una vez, ahora" en Enviar por email. El owner elige el envío único, el formulario
 * esconde día y hora, se manda en el momento (email capturado, nunca real) y no queda ningún envío
 * programado. A 1280 en claro y a 390 en oscuro, sin scroll lateral en el diálogo.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 150_000 });

async function openEmailDialog(page: Page) {
  await page.getByTestId('cdb-actions').click();
  await page.locator('[role="menuitem"][data-key="email"]').click();
  const dialog = page.getByTestId('cdb-email');
  await expect(dialog).toBeVisible();
  // Los envíos y los destinatarios se piden al abrir; en frío (next dev) la primera vez tarda.
  await expect(dialog.getByTestId('cdb-email-recipients')).toBeVisible({ timeout: 60_000 });
  return dialog;
}

for (const [width, colorScheme] of [
  [1280, 'light'],
  [390, 'dark'],
] as const) {
  test(`mandar un dashboard una vez, ahora, a ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    const name = `Once ${uid()}`;
    const created = await request.post('/api/crm/dashboards', { data: { name, template: 'sales', visibility: 'everyone' } });
    expect(created.ok(), await created.text()).toBe(true);
    const d = (await created.json()) as { id: string };

    await page.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'networkidle' });
    const dialog = await openEmailDialog(page);
    const freq = dialog.getByTestId('cdb-email-frequency');
    await expect(freq).toHaveValue('weekly');
    await freq.selectOption('once');
    // Sin día ni hora: sale ahora.
    await expect(dialog.getByTestId('cdb-email-hour')).toHaveCount(0);
    await expect(dialog.getByTestId('cdb-email-weekday')).toHaveCount(0);
    const boxes = dialog.getByTestId('cdb-email-recipients').locator('input[type="checkbox"]');
    await boxes.first().check();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const sent = page.waitForResponse((r) => r.url().includes('/api/crm/dashboards/send') && r.request().method() === 'POST');
    await dialog.getByTestId('cdb-email-create').click();
    const res = await sent;
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { sent: number }).sent).toBe(1);
    // No quedó programado y el formulario vuelve a uno nuevo.
    await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(0);
    await expect(freq).toHaveValue('weekly');
    await expect(dialog.getByTestId('cdb-email-create')).toBeDisabled();

    const file = process.env.E2E_MAIL_FILE;
    if (file && fs.existsSync(file)) {
      const mail = fs
        .readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { subject: string; text: string })
        .find((m) => m.subject.includes(name));
      expect(mail?.text).toContain(`/app/crm/dashboards?d=${d.id}`);
      expect(mail?.text).not.toContain('/email/unsubscribe');
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}
