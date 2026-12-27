import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: acción "Crear un registro" (como "Create record" de HubSpot) para
 * contactos, empresas, leads y objetos propios. En el editor se cambia el objeto de
 * contacto a empresa, se completan nombre y dominio, se guarda y vuelve igual. Por la
 * API, un contacto nuevo dispara el workflow y la empresa aparece. Después el editor
 * en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral. Workspace
 * propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-record-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('acción crear un registro: editor, guardado y la empresa creada; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfrecord-${tag}@crm-wfrecord-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Records', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Record ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [{ type: 'create_record', config: { object: 'contact', email: `ops-${tag}@record.test`, firstName: '', lastName: '' } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const action = page.getByTestId('workflow-action').first();
  await expect(action.getByTestId('workflow-record-object')).toHaveValue('contact', NAV);
  await expect(action.getByTestId('workflow-record-email')).toHaveValue(`ops-${tag}@record.test`);
  // Sin objetos propios no se ofrece esa opción.
  await expect(action.getByTestId('workflow-record-object').locator('option[value="custom"]')).toHaveCount(0);

  await action.getByTestId('workflow-record-object').selectOption('company');
  await expect(action.getByTestId('workflow-record-email')).toHaveCount(0);
  // Vacío no se guarda: el nombre queda marcado.
  await page.getByTestId('workflow-save').click();
  await expect(action.getByTestId('workflow-record-name')).toHaveAttribute('aria-invalid', 'true');
  await action.getByTestId('workflow-record-name').fill(`Casa ${tag}`);
  await action.getByTestId('workflow-record-domain').fill(`casa-${tag}.test`);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ actions: Array<{ type: string; config: Record<string, unknown> }> }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  expect(saved.actions[0]).toMatchObject({ type: 'create_record', config: { object: 'company', name: `Casa ${tag}`, domain: `casa-${tag}.test` } });
  expect(saved.actions[0].config.email).toBeUndefined();
  await page.reload();
  const again = page.getByTestId('workflow-action').first();
  await expect(again.getByTestId('workflow-record-object')).toHaveValue('company', NAV);
  await expect(again.getByTestId('workflow-record-name')).toHaveValue(`Casa ${tag}`);

  // Corre: un contacto nuevo crea la empresa.
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Rc${tag}`, email: `rc-${tag}@personal-record.test` } }));
  await expect
    .poll(async () => {
      const r = await ok<{ rows: Array<{ name: string; domain: string }> }>(ctx.request.get(`/api/crm/companies?q=${encodeURIComponent(`Casa ${tag}`)}`));
      return r.rows.map((c) => [c.name, c.domain]);
    }, NAV)
    .toEqual([[`Casa ${tag}`, `casa-${tag}.test`]]);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-record ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-action').first();
        await expect(box.getByTestId('workflow-record-domain')).toHaveValue(`casa-${tag}.test`, NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await box.locator('.wf-config select, .wf-config input').all()) {
          const b = await el.boundingBox();
          if (b) expect(b.x + b.width, label).toBeLessThanOrEqual((phone ? PHONE.width : 1280) + 1);
        }
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
