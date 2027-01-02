import { expect, test } from '@playwright/test';

/**
 * "Cliente nuevo" en el diálogo de proyecto. Un nombre que ya existe usa ese
 * cliente en vez de chocar con el duplicado, y si el proyecto falla después de
 * crear el cliente, el select lo sigue mostrando y el reintento lo guarda con él.
 * Selectores por nombre de campo y testid; los nombres son únicos por corrida.
 */
test.setTimeout(120_000);

type Client = { id: string; name: string };
type Project = { id: string; name: string; clientId: string | null };

async function clients(page: import('@playwright/test').Page): Promise<Client[]> {
  const r = await page.request.get('/api/time/clients');
  return ((await r.json()) as { clients: Client[] }).clients;
}

async function projectNamed(page: import('@playwright/test').Page, name: string): Promise<Project | undefined> {
  const r = await page.request.get('/api/time/projects');
  return ((await r.json()) as { projects: Project[] }).projects.find((p) => p.name === name);
}

test('un cliente nuevo con un nombre que ya existe usa ese cliente', async ({ page }) => {
  const tag = Math.random().toString(36).slice(2, 7);
  const clientName = `Acme ${tag}`;
  const made = await page.request.post('/api/time/clients', { data: { name: clientName } });
  expect(made.status()).toBe(201);

  await page.goto('/en/app/time/projects?new=1', { waitUntil: 'networkidle' });
  const pd = page.getByTestId('time-project-dialog');
  const name = `Reuse ${tag}`;
  await pd.locator('input[name=name]').fill(name);
  await pd.locator('select[name=client]').selectOption('__new__');
  // Otro uso de mayúsculas y espacios: el servidor lo consideraría el mismo nombre.
  await pd.locator('input[name=clientName]').fill(`  acme   ${tag.toUpperCase()} `);
  await pd.getByTestId('time-project-submit').click();
  await page.waitForURL(/\/app\/time\/projects\/tpr_/);

  const same = (await clients(page)).filter((c) => c.name.toLowerCase() === clientName.toLowerCase());
  expect(same).toHaveLength(1);
  expect((await projectNamed(page, name))?.clientId).toBe(same[0].id);
});

test('si el proyecto falla, el cliente recién creado queda elegido y el reintento lo usa', async ({ page }) => {
  const tag = Math.random().toString(36).slice(2, 7);
  const clientName = `Globex ${tag}`;
  const name = `Retry ${tag}`;

  await page.goto('/en/app/time/projects?new=1', { waitUntil: 'networkidle' });
  // El primer POST del proyecto falla como si se cortara la red.
  let failed = false;
  await page.route('**/api/time/projects', async (route) => {
    if (route.request().method() === 'POST' && !failed) {
      failed = true;
      await route.fulfill({ status: 500, json: { error: 'generic' } });
      return;
    }
    await route.continue();
  });

  const pd = page.getByTestId('time-project-dialog');
  await pd.locator('input[name=name]').fill(name);
  await pd.locator('select[name=client]').selectOption('__new__');
  await pd.locator('input[name=clientName]').fill(clientName);
  await pd.getByTestId('time-project-submit').click();
  await expect(pd.getByRole('alert')).toBeVisible();

  const created = (await clients(page)).find((c) => c.name === clientName);
  expect(created).toBeTruthy();
  // El select muestra el cliente creado, no "ninguno".
  const select = pd.locator('select[name=client]');
  await expect(select).toHaveValue(created!.id);

  await pd.getByTestId('time-project-submit').click();
  await page.waitForURL(/\/app\/time\/projects\/tpr_/);
  expect((await clients(page)).filter((c) => c.name === clientName)).toHaveLength(1);
  expect((await projectNamed(page, name))?.clientId).toBe(created!.id);
});
