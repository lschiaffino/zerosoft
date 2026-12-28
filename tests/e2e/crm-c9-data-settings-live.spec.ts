import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM C9: el resto de Ajustes › Datos en vivo. Con la pestaña abierta, otro
 * pedido al servidor (como otra sesión de otro admin) cambia el cambio
 * automático de etapa, el formulario de alta, la vista previa, los permisos de
 * un campo, una etiqueta de asociación y un tag, y la pestaña los toma sola,
 * sin recargar (sondeo de { data: true }, cada 15 s). A 1280 y a 390. Después,
 * la pestaña pasa la auditoría en el aspecto por defecto a 1280 (claro y
 * oscuro) y en los cinco a 390. Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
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

for (const phone of [false, true]) {
  test(`Ajustes › Datos: los demás paneles toman lo que cambia otra sesión (${phone ? 390 : 1280})`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const email = `c9-data-${uid()}@crm-c9-e2e.test`;
    const ctx = await contextFor(browser, baseURL!, email, phone, 'light');
    try {
      await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C9 data', locale: 'en', apps: ['crm'] } }));
      await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
      const tier = await ok<{ id: string }>(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'tier', label: 'Tier', type: 'text' } }));

      const page = await ctx.newPage();
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const auto = page.getByTestId('lifecycle-auto');
      await expect(auto).toBeChecked();
      // Las etiquetas y los tags propios son campos editables: se mira su valor.
      const ownLabels = page.getByTestId('assoc-labels-contact_company').locator('.assoc-labels-row input.assoc-labels-name');
      await expect(ownLabels).toHaveCount(0);
      const tagNames = page.locator('.tags-manager input.tags-name');
      await expect(tagNames).toHaveCount(0);
      const perms = page.getByTestId('field-perms').locator('.field-perms-row', { hasText: 'Tier' });
      await expect(perms.locator('.field-perms-count')).toHaveText('Can edit');
      await expect(page.getByTestId('create-form-row-custom.tier')).toHaveCount(0);
      await expect(page.getByTestId('preview-layout-props-row-custom.tier')).toHaveCount(0);

      // Otra sesión (otro pedido al servidor) cambia cada panel.
      await ok(ctx.request.patch('/api/crm/settings', { data: { lifecycleAuto: false } }));
      await ok(ctx.request.post('/api/crm/association-labels', { data: { pair: 'contact_company', name: 'Exec sponsor' } }));
      const tag = await ok<{ id: string }>(ctx.request.post('/api/crm/tags', { data: { name: 'Renewal', color: 'crm' } }));
      await ok(ctx.request.put(`/api/crm/field-permissions/${tier.id}`, { data: { rules: [{ subject: 'role:member', access: 'read' }] } }));
      await ok(ctx.request.put('/api/crm/create-form', { data: { entity: 'contacts', fields: [{ key: 'firstName', required: true }, { key: 'email' }, { key: 'custom.tier' }] } }));
      const preview = await ok<{ layout: { properties: string[]; sections: string[] } }>(ctx.request.get('/api/crm/layouts?kind=preview&entity=contacts'));
      await ok(ctx.request.put('/api/crm/layouts', { data: { kind: 'preview', entity: 'contacts', properties: [...preview.layout.properties, 'custom.tier'], sections: preview.layout.sections } }));

      // La pestaña abierta los toma sola.
      await expect(auto).not.toBeChecked({ timeout: 45_000 });
      await expect(ownLabels).toHaveValue('Exec sponsor', { timeout: 45_000 });
      await expect(tagNames).toHaveValue('Renewal', { timeout: 45_000 });
      await expect(perms.locator('.field-perms-count')).toHaveText('1 rule', { timeout: 45_000 });
      await expect(page.getByTestId('create-form-row-custom.tier')).toHaveCount(1, { timeout: 45_000 });
      await expect(page.getByTestId('preview-layout-props-row-custom.tier')).toHaveCount(1, { timeout: 45_000 });
      // Un nombre nuevo de otra sesión también llega al campo ya armado.
      await ok(ctx.request.patch(`/api/crm/tags/${tag.id}`, { data: { name: 'Renewal 2027' } }));
      await expect(tagNames).toHaveValue('Renewal 2027', { timeout: 45_000 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);

      if (phone) return;
      // La pestaña con todo eso, en los aspectos.
      const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
        { look: 'current', theme: 'light', phone: false },
        { look: 'current', theme: 'dark', phone: false },
        ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
      ];
      const errors: string[] = [];
      for (const combo of combos) {
        const c = await contextFor(browser, baseURL!, email, combo.phone, combo.theme);
        try {
          await ok(c.request.put('/api/profile/look', { data: { look: combo.look } }));
          const p = await c.newPage();
          p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
          p.on('response', (r) => {
            if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
          });
          await p.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
          await settle(p);
          await expect(p.locator('html')).toHaveAttribute('data-look', combo.look);
          await check(p, `crm c9 data settings ${combo.look} ${combo.theme} ${combo.phone ? 390 : 1280}`, { tap: combo.phone });
        } finally {
          await c.close();
        }
      }
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
