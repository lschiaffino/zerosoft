import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Workflows por criterios que miran la empresa del contacto, como en
 * HubSpot: cuando la empresa empieza a cumplir, el contacto se inscribe; con
 * reinscripción, vuelve a entrar después de otro cambio de la empresa. Las
 * inscripciones se ven en la página del workflow a 1280 y 390, en los cinco
 * aspectos, claro y oscuro. Datos propios con un tag único.
 */
ownWorkspace('crm-wf-related');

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

/** Un workflow sobre contactos cuyo criterio es el dominio de su empresa, y un contacto en una empresa que todavía no cumple. */
async function seed(request: APIRequestContext, tag: string, reenroll: boolean) {
  const wf = await ok<{ id: string }>(
    request.post('/api/crm/workflows', {
      data: {
        name: `Big ${tag}`,
        enabled: true,
        triggers: [{ type: 'criteria_met', config: { entity: 'contact' } }],
        settings: { reenroll, filters: [{ entity: 'company', field: 'domain', op: 'contains', value: `big-${tag}` }] },
        actions: [{ type: 'create_task', config: { subject: `Call ${tag}` } }],
      },
    }),
    201,
  );
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Acme ${tag}`, domain: `small-${tag}.test` } }), 201);
  await ok(request.post('/api/crm/contacts', { data: { firstName: `Gia${tag}`, email: `gia-${tag}@rel.test`, companyId: company.id } }), 201);
  await ok(request.post('/api/crm/contacts', { data: { firstName: `Noa${tag}`, email: `noa-${tag}@rel.test` } }), 201);
  return { wf, company };
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`criterios sobre la empresa a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('el contacto se inscribe cuando su empresa empieza a cumplir, y otra vez con reinscripción', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag, true);
      await page.goto(`/en/app/crm/workflows/${s.wf.id}`);
      const runs = page.getByTestId('workflow-runs');
      await expect(page.getByTestId('workflow-enrollment').first()).toBeVisible(NAV);
      await expect(runs.getByRole('link', { name: `Gia${tag}` })).toHaveCount(0);

      await ok(request.patch(`/api/crm/companies/${s.company.id}`, { data: { domain: `big-${tag}.test` } }));
      await page.reload();
      await expect(runs.getByRole('link', { name: `Gia${tag}` })).toBeVisible(NAV);
      await expect(runs.getByRole('link', { name: `Noa${tag}` })).toHaveCount(0);
      await noHorizontalScroll(page);

      // Otro cambio de la empresa que la saca y la vuelve a meter: entra de nuevo.
      await ok(request.patch(`/api/crm/companies/${s.company.id}`, { data: { domain: `small-${tag}.test` } }));
      await ok(request.patch(`/api/crm/companies/${s.company.id}`, { data: { domain: `big-${tag}-2.test` } }));
      await page.reload();
      await expect(runs.getByRole('link', { name: `Gia${tag}` })).toHaveCount(2, NAV);
      await noHorizontalScroll(page);
    });
  });
}

test('las inscripciones por un cambio de la empresa se leen en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag, false);
  await ok(request.patch(`/api/crm/companies/${s.company.id}`, { data: { domain: `big-${tag}.test` } }));
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(`/en/app/crm/workflows/${s.wf.id}`);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const runs = page.getByTestId('workflow-runs');
          await expect(runs.getByRole('link', { name: `Gia${tag}` })).toBeVisible(NAV);
          await runs.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`wf-related-${look}-${theme}-${vw}.png`) });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
