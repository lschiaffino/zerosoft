import { expect, test, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew › Tareas: filtrar por repositorio (aparece con tareas en dos o más repos; los números de las pestañas lo siguen)
 * y la búsqueda de la lista igual que ⌘K: cada palabra en cualquier parte, sin acentos, también en el pedido. Una
 * persona propia (cookie zs_e2e_as). Sin textos de la interfaz en los selectores: testids, roles y lo que se creó.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const row = (page: Page, title: string) => page.getByTestId('crew-row').filter({ hasText: title });

test('filtrar la lista por repositorio y buscar por el pedido sin acentos', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-list-${tag}@crew-list-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'List', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  // Con un solo repo no hay filtro.
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web', 'acme/api'] } }));
  const login = `Login ${tag}`;
  const docs = `Docs ${tag}`;
  const hook = `Webhook ${tag}`;
  await ok(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title: login, prompt: 'Arreglá la migración de pagos' } }));
  await ok(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title: docs, prompt: 'Add a getting started section to the README.' } }));
  await setup.close();

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await expect(row(page, login)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('crew-repo-filter')).toHaveCount(0);

  // Una tarea en otro repo: aparece el filtro, con "todos" elegido.
  await ok(ctx.request.post('/api/crew/tasks', { data: { repo: 'acme/api', title: hook, prompt: 'Retry the webhook on 5xx.' } }));
  await page.reload({ waitUntil: 'networkidle' });
  const filter = page.getByTestId('crew-repo-filter');
  await expect(filter).toBeVisible({ timeout: 60_000 });
  await expect(filter).toHaveValue('');
  await expect(page.getByTestId('crew-view-all')).toContainText('3');
  await page.screenshot({ path: test.info().outputPath('crew-list-filter-1280-light.png') });

  await filter.selectOption('acme/api');
  await expect(row(page, hook)).toBeVisible();
  await expect(row(page, login)).toHaveCount(0);
  await expect(row(page, docs)).toHaveCount(0);
  await expect(page.getByTestId('crew-view-all')).toContainText('1');

  // La búsqueda se suma al repo: "migracion" (sin acento, solo está en el pedido) no está en acme/api…
  const search = page.getByTestId('crew-search');
  await search.fill('migracion');
  await expect(page.getByTestId('crew-row')).toHaveCount(0);
  // …y en acme/web encuentra Login y no Docs.
  await filter.selectOption('acme/web');
  await expect(row(page, login)).toBeVisible();
  await expect(row(page, docs)).toHaveCount(0);
  // Palabras en otro orden y con mayúsculas.
  await search.fill(`PAGOS ${tag}`);
  await expect(row(page, login)).toBeVisible();
  await expect(page.getByTestId('crew-row')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('crew-list-search-1280-light.png') });
  await filter.selectOption('');
  await search.fill('');
  await expect(page.getByTestId('crew-row')).toHaveCount(3);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: el filtro y la búsqueda no corren la página de costado y se pueden tocar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await p.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const f = p.getByTestId('crew-repo-filter');
    await expect(f).toBeVisible({ timeout: 60_000 });
    for (const el of [f, p.getByTestId('crew-search')]) {
      const box = await el.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      await f.selectOption('acme/api');
      await expect(row(p, hook)).toBeVisible();
      await p.screenshot({ path: test.info().outputPath('crew-list-filter-390-dark.png') });
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await settle(p);
  await check(p, 'crew list filter 390 dark', { tap: true });
  await phone.close();
});
