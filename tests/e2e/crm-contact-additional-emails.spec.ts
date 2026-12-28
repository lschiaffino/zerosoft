import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Emails adicionales de un contacto (como hs_additional_emails de HubSpot):
 * en la ficha y en la vista previa la propiedad Email muestra el principal y
 * "+N"; el panel agrega, quita y pasa uno a principal, avisa si el email es de
 * otro contacto, y cierra con Esc o con un clic afuera. A 1280 y 390.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function contact(request: APIRequestContext, data: Record<string, unknown>): Promise<{ id: string }> {
  const res = await request.post('/api/crm/contacts', { data });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string };
}

async function emailsOf(request: APIRequestContext, id: string): Promise<{ email: string; additional: string[] }> {
  const res = await request.get(`/api/crm/contacts/${id}`);
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { contact: { email: string }; additionalEmails: string[] };
  return { email: body.contact.email, additional: body.additionalEmails };
}

const patched = (page: Page, id: string) =>
  page.waitForResponse((r) => r.url().endsWith(`/api/crm/contacts/${id}`) && r.request().method() === 'PATCH');

for (const width of [1280, 390] as const) {
  test(`ficha: agregar, pasar a principal y quitar emails adicionales (${width})`, async ({ page, request }) => {
    test.setTimeout(180_000);
    const tag = uid();
    const primary = `main-${tag}@extra-e2e.io`;
    const second = `second-${tag}@extra-e2e.io`;
    const added = `added-${tag}@extra-e2e.io`;
    const c = await contact(request, { firstName: 'Emails', lastName: tag, email: primary, additionalEmails: [second] });
    const other = await contact(request, { firstName: 'Otro', lastName: tag, email: `other-${tag}@extra-e2e.io` });

    await page.setViewportSize({ width, height: 900 });
    // A 390 las propiedades viven en su pestaña.
    await page.goto(`/en/app/crm/contacts/${c.id}?tab=properties`, { waitUntil: 'networkidle' });
    const row = page.locator('[data-prop="email"]').first();
    const toggle = row.getByTestId('contact-emails-toggle');
    await expect(toggle).toHaveText('+1');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.click();
    const panel = page.getByTestId('contact-emails-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('contact-email-row')).toHaveCount(2);
    await expect(panel.locator('[data-testid="contact-email-row"][data-primary="true"]')).toContainText(primary);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    // Agregar con Enter.
    await panel.getByTestId('contact-email-add-input').fill(added);
    let saved = patched(page, c.id);
    await panel.getByTestId('contact-email-add-input').press('Enter');
    expect((await saved).status()).toBe(200);
    await expect(panel.getByTestId('contact-email-row')).toHaveCount(3);
    expect((await emailsOf(request, c.id)).additional).toEqual([second, added]);

    // El email de otro contacto: aviso con su enlace y nada cambia.
    await panel.getByTestId('contact-email-add-input').fill(`OTHER-${tag}@extra-e2e.io`);
    saved = patched(page, c.id);
    await panel.getByTestId('contact-email-add').click();
    expect((await saved).status()).toBe(409);
    await expect(panel.getByTestId('contact-email-taken-link')).toHaveAttribute('href', new RegExp(`/app/crm/contacts/${other.id}$`));
    expect((await emailsOf(request, c.id)).additional).toEqual([second, added]);
    await panel.getByTestId('contact-email-add-input').fill('');

    // Pasar uno a principal: el viejo principal queda como adicional.
    saved = patched(page, c.id);
    await panel.locator('[data-testid="contact-email-row"][data-primary="false"]', { hasText: added }).getByTestId('contact-email-make-primary').click();
    expect((await saved).status()).toBe(200);
    await expect(panel.locator('[data-testid="contact-email-row"][data-primary="true"]')).toContainText(added);
    const afterSwap = await emailsOf(request, c.id);
    expect(afterSwap.email).toBe(added);
    expect([...afterSwap.additional].sort()).toEqual([primary, second].sort());

    // Quitar uno.
    saved = patched(page, c.id);
    await panel.locator('[data-testid="contact-email-row"][data-primary="false"]', { hasText: second }).getByTestId('contact-email-remove').click();
    expect((await saved).status()).toBe(200);
    await expect(panel.getByTestId('contact-email-row')).toHaveCount(2);
    expect((await emailsOf(request, c.id)).additional).toEqual([primary]);

    // Esc cierra y devuelve el foco al botón; la propiedad muestra el principal nuevo y "+1".
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect(row.locator('a.prop-link')).toHaveAttribute('href', `mailto:${added}`);
    await expect(toggle).toHaveText('+1');

    // Un clic afuera también cierra.
    await toggle.click();
    await expect(page.getByTestId('contact-emails-panel')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('contact-emails-panel')).toHaveCount(0);
  });
}

test('vista previa: "+N" en la propiedad Email y la lista encuentra por un email adicional', async ({ page, request }) => {
  test.setTimeout(120_000);
  const tag = uid();
  const extra = `alias-${tag}@extra-e2e.io`;
  const c = await contact(request, { firstName: 'Preview', lastName: tag, email: `p-${tag}@extra-e2e.io`, additionalEmails: [extra] });

  // La búsqueda de la lista lo encuentra por el adicional.
  await page.goto(`/en/app/crm/contacts?q=${encodeURIComponent(`alias-${tag}`)}`, { waitUntil: 'networkidle' });
  const name = page.getByTestId('record-name').filter({ hasText: `Preview ${tag}` });
  await expect(name).toHaveCount(1);
  await name.click();
  const preview = page.getByTestId('record-preview');
  const toggle = preview.locator('[data-prop="email"]').getByTestId('contact-emails-toggle');
  await expect(toggle).toHaveText('+1');
  await toggle.click();
  const panel = preview.getByTestId('contact-emails-panel');
  await expect(panel.getByTestId('contact-email-row')).toHaveCount(2);

  const saved = patched(page, c.id);
  await panel.locator('[data-testid="contact-email-row"][data-primary="false"]', { hasText: extra }).getByTestId('contact-email-remove').click();
  expect((await saved).status()).toBe(200);
  await expect(panel.getByTestId('contact-email-row')).toHaveCount(1);
  // Esc cierra el panel y la vista previa sigue abierta.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(preview).toBeVisible();
  expect((await emailsOf(request, c.id)).additional).toEqual([]);
});
