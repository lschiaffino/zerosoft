import { expect, test } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

test('Cal: duplicar un tipo de evento desde la lista abre la copia con sus preguntas', async ({ page, request }) => {
  const slug = `dup-${uid()}`;
  const et = await (
    await request.post('/api/calendar/event-types', {
      data: { slug, title: `Dup ${slug}`, durationMin: 45, fields: [{ name: 'company', label: 'Company', type: 'text', required: true }] },
    })
  ).json();
  await page.goto('/en/app/calendar/event-types', { waitUntil: 'networkidle' });

  const row = page.getByTestId('cal-event-list').getByRole('listitem').filter({ has: page.locator(`a[href$="/event-types/${et.id}"]`) });
  await row.getByTestId('cal-duplicate').click();
  await page.waitForURL((u) => /\/event-types\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.endsWith(et.id));

  const copyId = new URL(page.url()).pathname.split('/').pop()!;
  const copy = await (await request.get(`/api/calendar/event-types/${copyId}`)).json();
  expect(copy.slug).toBe(`${slug}-copy`);
  expect(copy.duration_min).toBe(45);
  expect(copy.fieldsParsed).toEqual(et.fieldsParsed);
  await expect(page.getByLabel('Title')).toHaveValue(copy.title);
  await expect(page.getByRole('tab', { name: /^Questions/ })).toBeVisible();
});

test('Cal: con cambios sin guardar el editor no duplica', async ({ page, request }) => {
  const et = await (await request.post('/api/calendar/event-types', { data: { slug: `dupe-${uid()}`, title: 'Dirty', durationMin: 30 } })).json();
  await page.goto(`/en/app/calendar/event-types/${et.id}`, { waitUntil: 'networkidle' });
  const duplicate = page.getByTestId('cal-duplicate');
  await expect(duplicate).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByLabel('Title').fill('Dirty renamed');
  await expect(duplicate).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled: Playwright no hace clic en un botón deshabilitado sin force.
  await duplicate.click({ force: true });
  await expect(page.getByLabel('Title')).toHaveValue('Dirty renamed');
  await expect(page).toHaveURL(new RegExp(`/event-types/${et.id}$`));
});
