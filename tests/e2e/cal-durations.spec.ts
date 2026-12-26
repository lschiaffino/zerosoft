import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: '09:00', endTime: '17:00' }));

async function eventType(request: APIRequestContext, bookingRules: Record<string, unknown> = {}) {
  const res = await request.post('/api/calendar/event-types', {
    data: { slug: `dur-${uid()}`, title: `Durations ${uid()}`, durationMin: 30, active: true, bookingRules },
  });
  expect(res.status()).toBe(201);
  const et = (await res.json()) as { id: string; slug: string; title: string };
  await request.post(`/api/calendar/event-types/${et.id}/availability`, { data: { rules: ALL_DAYS } });
  const { handle } = (await (await request.get('/api/calendar/config')).json()) as { handle: string };
  return { ...et, handle };
}

/** Primer día con lugar del mes visible (o del siguiente). */
async function pickFirstOpenDay(page: Page) {
  const open = page.locator('button.bk-day.is-open');
  await expect(page.locator('.bk-grid')).not.toHaveAttribute('aria-busy', 'true');
  if ((await open.count()) === 0) await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await open.first().click();
}

test('Cal: el anfitrión ofrece varias duraciones desde el editor', async ({ page, request }) => {
  const et = await eventType(request);
  await page.goto(`/en/app/calendar/event-types/${et.id}`, { waitUntil: 'networkidle' });
  const group = page.getByRole('group', { name: /Other durations guests can choose/ });
  // La principal (30) no se ofrece como extra.
  await expect(group.getByRole('checkbox', { name: '30 min' })).toHaveCount(0);
  await group.getByRole('checkbox', { name: '15 min' }).check();
  await group.getByRole('checkbox', { name: '60 min' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Changes saved' })).toBeVisible({ timeout: 20_000 });
  const after = await (await request.get(`/api/calendar/event-types/${et.id}`)).json();
  expect(after.bookingRulesParsed.durationOptions).toEqual([15, 60]);

  // La lista de tipos de evento muestra las tres.
  await page.goto('/en/app/calendar/event-types');
  await expect(page.locator('.cal-row').filter({ hasText: et.title })).toContainText('15, 30, or 60 min');
});

test('Cal: el invitado elige la duración y la reserva sale con ese largo', async ({ page, request }) => {
  const et = await eventType(request, { durationOptions: [60] });
  await page.goto(`/en/book/${et.handle}/${et.slug}`);
  const picker = page.getByRole('radiogroup', { name: 'Duration' });
  await expect(picker.getByRole('radio', { name: '30 min' })).toHaveAttribute('aria-checked', 'true');
  // Flechas entre opciones, como un grupo de radios.
  await picker.getByRole('radio', { name: '30 min' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(picker.getByRole('radio', { name: '60 min' })).toHaveAttribute('aria-checked', 'true');
  await expect(picker.getByRole('radio', { name: '60 min' })).toBeFocused();

  await pickFirstOpenDay(page);
  const slot = page.locator('button.booking-slot').first();
  await expect(slot).toBeVisible();
  await slot.click();
  await page.getByLabel('Name').fill('Guest Durations');
  await page.getByLabel('Email').fill('durations@example.com');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/calendar/bookings') && r.request().method() === 'POST');
  await page.getByTestId('bk-confirm').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const booking = (await res.json()) as { startsAt: string; endsAt: string; manageToken: string };
  expect(Date.parse(booking.endsAt) - Date.parse(booking.startsAt)).toBe(60 * 60_000);

  // La página de gestión muestra el largo de la reserva, no el del evento.
  await page.goto(`/en/book/manage/${booking.manageToken}`);
  await expect(page.locator('.bk-meta')).toContainText('60 min');
});

test('Cal: ?duration= preelige una duración ofrecida y el server rechaza otra', async ({ page, request }) => {
  const et = await eventType(request, { durationOptions: [15, 60] });
  await page.goto(`/en/book/${et.handle}/${et.slug}?duration=15`);
  await expect(page.getByRole('radio', { name: '15 min' })).toHaveAttribute('aria-checked', 'true');

  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const bad = await request.get(`/api/calendar/event-types/${et.id}/slots?date=${day}&timezone=UTC&duration=45`);
  expect((await bad.json()).slots).toEqual([]);
  const { slots } = await (await request.get(`/api/calendar/event-types/${et.id}/slots?date=${day}&timezone=UTC&duration=60`)).json();
  const post = await request.post('/api/calendar/bookings', {
    data: { eventTypeId: et.id, email: 'g@example.com', name: 'G', start: slots[0].start, timezone: 'UTC', durationMin: 45 },
  });
  expect(post.status()).toBe(409);
});

test('Cal: el selector de duración entra a 390 px sin scroll lateral', async ({ page, request }) => {
  const et = await eventType(request, { durationOptions: [15, 45, 60, 90] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/book/${et.handle}/${et.slug}`);
  const radios = page.getByRole('radio');
  await expect(radios).toHaveCount(5);
  for (const box of await Promise.all((await radios.all()).map((r) => r.boundingBox()))) {
    expect(box!.height).toBeGreaterThanOrEqual(40);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
