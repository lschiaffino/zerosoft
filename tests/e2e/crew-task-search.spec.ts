import { expect, test } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * Crew en ⌘K: una tarea se encuentra por lo que se le pidió, sin acentos y con las palabras en otro orden. Antes solo
 * se buscaba "título repo rama" tal cual, así que "migracion pagos" no encontraba nada. Una persona propia (cookie
 * zs_e2e_as) para no tocar al usuario demo. Sin textos de la interfaz en los selectores: roles y lo que se creó.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

test('⌘K encuentra una tarea de Crew por su pedido, sin acentos y en cualquier orden', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-search-${tag}@crew-search-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Search', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const title = `Cleanup ${tag}`;
  const { task } = await ok<{ task: { id: string } }>(
    r.post('/api/crew/tasks', { data: { repo: 'acme/web', title, prompt: `Arreglá la migración de pagos ${tag}` } }),
  );
  // La búsqueda de la API ya encuentra la tarea (y en `next dev` la ruta queda compilada antes de abrir ⌘K).
  await expect
    .poll(async () => JSON.stringify(await (await r.get(`/api/search?q=${encodeURIComponent(`migracion ${tag}`)}`, { timeout: 120_000 })).json()), { timeout: 150_000 })
    .toContain(task.id);
  await setup.close();

  for (const vp of [
    { name: '1280-light', width: 1280, height: 860, scheme: 'light' as const },
    { name: '390-dark', width: 390, height: 844, scheme: 'dark' as const },
  ]) {
    const ctx = await browser.newContext({ baseURL, viewport: { width: vp.width, height: vp.height } });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, vp.scheme);
    const page = await ctx.newPage();
    await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    // Sin acento, en otro orden, y palabras que solo están en el pedido.
    const searched = page.waitForResponse((res) => res.url().includes('/api/search?'), { timeout: 120_000 });
    await dialog.getByRole('combobox').fill(`pagos ${tag} migracion`);
    await searched;
    const hit = dialog.getByRole('option').filter({ hasText: title });
    await expect(hit).toHaveCount(1, { timeout: 90_000 });
    await page.screenshot({ path: test.info().outputPath(`crew-task-search-${vp.name}.png`) });
    // Una palabra que no está en la tarea la deja afuera.
    await dialog.getByRole('combobox').fill(`pagos ${tag} stripe`);
    await expect(dialog.getByRole('option').filter({ hasText: title })).toHaveCount(0, { timeout: 90_000 });
    await dialog.getByRole('combobox').fill(`migracion ${tag}`);
    await expect(hit).toHaveCount(1, { timeout: 90_000 });
    await hit.click();
    await expect(page).toHaveURL(new RegExp(`/app/crew/t/${task.id}$`));
    await ctx.close();
  }
});
