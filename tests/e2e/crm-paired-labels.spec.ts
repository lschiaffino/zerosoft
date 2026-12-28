import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * CRM: etiquetas de asociación pareadas, como las de HubSpot. Una etiqueta
 * lleva otro nombre desde la otra punta ("Jefe de" / "Reporta a"): Ajustes ›
 * Datos pone los dos nombres y cada ficha muestra el suyo. Datos propios con
 * un tag único, en un workspace propio.
 */
ownWorkspace('crm-paired-labels');

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const r = await res;
  expect(r.status(), `${r.url()} → ${await r.text()}`).toBe(status);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

type Label = { id: string; name: string; inverse_name: string };

/** Un contacto en un deal y una etiqueta pareada de deal ↔ contacto. */
async function seed(request: APIRequestContext, tag: string) {
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: `Pat${tag}`, email: `pat-${tag}@example.com` } }), 201);
  // Un workspace nuevo no trae pipelines: se arma uno con una etapa.
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Paired ${tag}` } }), 201);
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }), 201);
  const deal = await ok<{ id: string }>(
    request.post('/api/crm/deals', { data: { name: `Paired ${tag}`, pipelineId: pipeline.id, stageId: stage.id, contactIds: [contact.id] } }),
    201,
  );
  const label = await ok<Label>(
    request.post('/api/crm/association-labels', { data: { pair: 'deal_contact', name: `Decider ${tag}`, inverseName: `Decides on ${tag}` } }),
    201,
  );
  const saved = async () => {
    const a = await ok<{ contacts: Array<{ id: string; labels?: string[] }> }>(request.get(`/api/crm/associations?type=deal&id=${deal.id}`));
    return a.contacts.find((c) => c.id === contact.id)?.labels ?? [];
  };
  return { contact, deal, label, value: `custom:${label.id}`, saved };
}

/** Marca exactamente `values` en el panel del botón y espera a que el servidor lo guarde (reintenta si la página no hidrató). */
async function pickLabels(page: Page, button: Locator, values: string[], saved: () => Promise<string[]>) {
  await expect(async () => {
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    const pop = page.getByTestId('assoc-labels-pop');
    await expect(pop).toBeVisible({ timeout: 3_000 });
    for (const box of await pop.getByTestId('assoc-label-option').all()) {
      const want = values.includes((await box.getAttribute('data-value')) ?? '');
      if ((await box.isChecked()) === want) continue;
      await box.setChecked(want);
      await expect(box).toBeEnabled();
    }
    await expect.poll(async () => (await saved()).slice().sort(), { timeout: 5_000 }).toEqual(values.slice().sort());
  }).toPass({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('assoc-labels-pop')).toHaveCount(0);
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`etiquetas pareadas a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('Ajustes pone el nombre de cada lado y cada ficha muestra el suyo', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const related = name === '390' ? '?tab=related' : '';

      // Ajustes › Datos: una etiqueta nueva con los dos nombres, y se cambia el segundo de la que ya estaba.
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const section = page.getByTestId('assoc-labels-deal_contact');
      const row = (id: string) => section.locator(`[data-testid="assoc-labels-row"][data-id="${id}"]`);
      await expect(row(s.label.id)).toBeVisible(NAV);
      // Hasta que la página hidrata, lo tipeado no llega al estado y el botón sigue apagado: se reintenta.
      await expect(async () => {
        await section.getByTestId('assoc-labels-input-deal_contact').fill(`Signer ${tag}`);
        await section.getByTestId('assoc-labels-inverse-input-deal_contact').fill(`Signed by ${tag}`);
        await expect(section.getByTestId('assoc-labels-add-deal_contact')).toBeEnabled({ timeout: 2_000 });
      }).toPass({ timeout: 60_000 });
      const created = page.waitForResponse((r) => r.url().includes('/api/crm/association-labels') && r.request().method() === 'POST');
      await section.getByTestId('assoc-labels-inverse-input-deal_contact').press('Enter');
      const res = await created;
      expect(res.status()).toBe(201);
      const signer = (await res.json()) as Label;
      expect(signer.inverse_name).toBe(`Signed by ${tag}`);
      await expect(row(signer.id)).toHaveAttribute('data-paired', 'true', NAV);
      await expect(row(signer.id).getByTestId('assoc-labels-inverse')).toHaveValue(`Signed by ${tag}`);
      await expect(section.getByTestId('assoc-labels-inverse-input-deal_contact')).toHaveValue('');

      const inverse = row(s.label.id).getByTestId('assoc-labels-inverse');
      await expect(inverse).toHaveValue(`Decides on ${tag}`);
      await inverse.fill('Discarded');
      await inverse.press('Escape');
      await expect(inverse).toHaveValue(`Decides on ${tag}`);
      await inverse.fill(`Deal decided by ${tag}`);
      const renamed = page.waitForResponse((r) => r.url().includes('/api/crm/association-labels') && r.request().method() === 'PATCH');
      await inverse.press('Enter');
      expect((await renamed).status()).toBe(200);
      await expect
        .poll(async () => (await ok<{ rows: Label[] }>(request.get('/api/crm/association-labels?pair=deal_contact'))).rows.find((l) => l.id === s.label.id)?.inverse_name)
        .toBe(`Deal decided by ${tag}`);
      await noHorizontalScroll(page);

      // Ficha del deal: la tarjeta Contactos ofrece y muestra el nombre que describe al contacto.
      await page.goto(`/en/app/crm/deals/${s.deal.id}${related}`, { waitUntil: 'networkidle' });
      const fromDeal = page.locator('[data-card="deal.contacts"]').getByTestId('assoc-labels-btn');
      await expect(fromDeal).toHaveAttribute('data-labels', '', NAV);
      await pickLabels(page, fromDeal, [s.value], s.saved);
      await expect(fromDeal).toContainText(`Decider ${tag}`);
      await expect(fromDeal).not.toContainText(`Deal decided by ${tag}`);
      await noHorizontalScroll(page);

      // Ficha del contacto: la tarjeta Deals muestra el nombre de la otra punta, y se cambia ahí.
      await page.goto(`/en/app/crm/contacts/${s.contact.id}${related}`, { waitUntil: 'networkidle' });
      const fromContact = page.locator('[data-card="contact.deals"]').getByTestId('assoc-labels-btn');
      await expect(fromContact).toHaveAttribute('data-labels', s.value, NAV);
      await expect(fromContact).toContainText(`Deal decided by ${tag}`);
      await fromContact.click();
      const option = page.getByTestId('assoc-labels-pop').locator(`[data-testid="assoc-label-option"][data-value="${s.value}"]`);
      await expect(option).toBeChecked();
      await page.keyboard.press('Escape');
      await pickLabels(page, fromContact, [], s.saved);
      await noHorizontalScroll(page);
    });
  });
}

test('las etiquetas pareadas se leen en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto('/en/app/crm/settings?tab=data');
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const section = page.getByTestId('assoc-labels-deal_contact');
          await expect(section.locator(`[data-testid="assoc-labels-row"][data-id="${s.label.id}"]`).getByTestId('assoc-labels-inverse')).toHaveValue(`Decides on ${tag}`, NAV);
          await section.scrollIntoViewIfNeeded();
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`paired-labels-settings-${look}-${theme}-${vw}.png`) });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});

test('a 390 los dos nombres de una etiqueta pareada larga se apilan a lo ancho; a 1280 van lado a lado', async ({ page, request }) => {
  test.setTimeout(180_000);
  const tag = uid();
  const long = await ok<Label>(
    request.post('/api/crm/association-labels', {
      data: { pair: 'deal_contact', name: `Executive sponsor of the renewal ${tag}`, inverseName: `Sponsors the renewal of this deal ${tag}` },
    }),
    201,
  );
  const box = async (l: Locator) => {
    const b = await l.boundingBox();
    expect(b).not.toBeNull();
    return b!;
  };
  for (const vw of [390, 1280]) {
    await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
    await page.goto('/en/app/crm/settings?tab=data');
    const row = page.getByTestId('assoc-labels-deal_contact').locator(`[data-testid="assoc-labels-row"][data-id="${long.id}"]`);
    const name = row.getByTestId('assoc-labels-name');
    const inverse = row.getByTestId('assoc-labels-inverse');
    await expect(inverse).toHaveValue(`Sponsors the renewal of this deal ${tag}`, NAV);
    await row.scrollIntoViewIfNeeded();
    const [n, i, r] = [await box(name), await box(inverse), await box(row)];
    if (vw === 390) {
      // Uno abajo del otro, cada uno con casi todo el ancho de la fila.
      expect(i.y).toBeGreaterThanOrEqual(n.y + n.height - 1);
      expect(n.width).toBeGreaterThan(r.width * 0.7);
      expect(i.width).toBeGreaterThan(r.width * 0.7);
    } else {
      expect(Math.abs(i.y - n.y)).toBeLessThan(2);
      expect(i.x).toBeGreaterThan(n.x + n.width - 1);
    }
    await noHorizontalScroll(page);
    await page.screenshot({ path: test.info().outputPath(`paired-labels-long-${vw}.png`) });
  }
});
