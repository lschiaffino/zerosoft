import { expect, test, type APIResponse, type Page } from '@playwright/test';

/**
 * CRM: registrar un SMS, un mensaje de LinkedIn o un correo postal desde el timeline, como "Log activity" de
 * HubSpot. El composer de llamada tiene un canal; cada canal ofrece sus resultados (ninguno en el correo
 * postal) y solo la llamada tiene duración. Lo registrado queda en el timeline con su canal. A 1280 y a 390,
 * sin scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 900 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test(`registrar SMS, LinkedIn y correo postal desde el timeline (${name})`, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const contact = await ok<{ id: string }>(
      request.post('/api/crm/contacts', { data: { firstName: 'Lia', lastName: `Chan ${tag}`, email: `lia-${tag}@channels-e2e.io` } }),
    );
    await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const composer = panel(page).getByTestId('timeline-composer');
    const items = panel(page).getByTestId('crm-timeline-item');

    async function log(channel: string, subject: string, outcome?: string) {
      await panel(page).getByTestId('timeline-tab-call').click();
      await panel(page).getByTestId('timeline-create-call').click();
      await composer.getByTestId('timeline-call-channel').selectOption(channel);
      if (outcome) await composer.getByTestId('timeline-outcome').selectOption(outcome);
      await composer.getByTestId('timeline-subject').fill(subject);
      await composer.getByTestId('timeline-composer-submit').click();
      await expect(items.filter({ hasText: subject })).toHaveAttribute('data-channel', channel);
    }

    // SMS: sus resultados (respondió, entregado), sin duración.
    await panel(page).getByTestId('timeline-tab-call').click();
    await panel(page).getByTestId('timeline-create-call').click();
    await composer.getByTestId('timeline-call-channel').selectOption('sms');
    const smsOutcomes = await composer.getByTestId('timeline-outcome').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(smsOutcomes).toEqual(['', 'replied', 'delivered']);
    await expect(composer.locator('.tl-duration')).toHaveCount(0);
    // Correo postal: sin resultado.
    await composer.getByTestId('timeline-call-channel').selectOption('postal');
    await expect(composer.getByTestId('timeline-outcome')).toHaveCount(0);
    // De vuelta a llamada: resultados de llamada y duración.
    await composer.getByTestId('timeline-call-channel').selectOption('');
    await expect(composer.getByTestId('timeline-outcome').locator('option[value="no_answer"]')).toHaveCount(1);
    await expect(composer.locator('.tl-duration')).toHaveCount(1);
    await noSideScroll(page);
    await page.keyboard.press('Escape');

    await log('sms', `Sms ${tag}`, 'replied');
    await log('linkedin', `Linkedin ${tag}`, 'read_no_reply');
    await log('postal', `Letter ${tag}`);
    await noSideScroll(page);
    // El tipo con el autor ("LinkedIn message by …") no pisa la hora, ni a 390.
    const linkedinCard = items.filter({ hasText: `Linkedin ${tag}` });
    const label = await linkedinCard.locator('.atl-title .tl-type').boundingBox();
    const when = await linkedinCard.locator('.atl-when').boundingBox();
    expect(label && when).toBeTruthy();
    if (label && when && Math.abs(label.y - when.y) < label.height) expect(label.x + label.width).toBeLessThanOrEqual(when.x + 1);

    // Por la API quedan como llamadas con su canal.
    const list = await ok<{ rows: Array<{ subject: string; type: string; channel: string; outcome: string }> }>(
      request.get(`/api/crm/activities?contactId=${contact.id}`),
    );
    const bySubject = new Map(list.rows.map((r) => [r.subject, r]));
    expect(bySubject.get(`Sms ${tag}`)).toMatchObject({ type: 'call', channel: 'sms', outcome: 'replied' });
    expect(bySubject.get(`Linkedin ${tag}`)).toMatchObject({ type: 'call', channel: 'linkedin', outcome: 'read_no_reply' });
    expect(bySubject.get(`Letter ${tag}`)).toMatchObject({ type: 'call', channel: 'postal', outcome: '' });
  });
}
