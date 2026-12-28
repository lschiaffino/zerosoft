import { expect, test, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: "Visto" por archivo en la pestaña Cambios. Marcarlo pliega el archivo y queda guardado en el navegador; un
 * seguimiento que vuelve a cambiar el archivo lo trae abierto, sin marcar y con el aviso de que cambió. Una persona
 * propia (cookie zs_e2e_as) para cambiar el aspecto sin tocar al usuario demo. Sin textos visibles en los selectores.
 */
test.setTimeout(600_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const isOpen = (page: Page) => page.getByTestId('crew-diff-file').first().evaluate((el) => (el as HTMLDetailsElement).open);

async function openChanges(page: Page, id: string) {
  await page.goto(`/en/app/crew/t/${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
  // Un clic antes de hidratar se pierde (next dev compila tarde): se repite hasta que la pestaña cambia.
  await expect(async () => {
    await page.getByTestId('crew-tab-changes').click();
    await expect(page.locator('#cw-panel-changes')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId('crew-diff-file')).toHaveCount(1, { timeout: 120_000 });
}

test('marcar un archivo como visto lo pliega, sobrevive la recarga y vuelve si el agente lo cambia', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-viewed-${tag}@crew-viewed-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = ctx.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Viewed', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  const { task } = await ok<{ task: { id: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', title: `Viewed ${tag}`, prompt: 'Add a getting started section to the README.' } }));
  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();

  await openChanges(page, task.id);
  const file = page.getByTestId('crew-diff-file').first();
  const box = page.getByTestId('crew-diff-viewed').first();
  const seen = page.getByTestId('crew-diff-seen');
  await expect(file).toHaveAttribute('data-viewed', 'unviewed');
  await expect(seen).toHaveAttribute('data-seen', '0');
  expect(await isOpen(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('crew-viewed-before-1280-light.png') });

  // Visto: se pliega (el clic en el checkbox no abre ni cierra el archivo por su cuenta) y cuenta 1 de 1.
  await box.click();
  await expect(box).toBeChecked();
  await expect(file).toHaveAttribute('data-viewed', 'viewed');
  await expect(seen).toHaveAttribute('data-seen', '1');
  await expect.poll(() => isOpen(page)).toBe(false);
  await expect(file.locator('.cw-diff-table')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('crew-viewed-after-1280-light.png') });

  // Recargar: sigue visto y plegado. La cabecera lo abre sin desmarcarlo, y con el teclado se desmarca y se marca.
  await openChanges(page, task.id);
  await expect(box).toBeChecked();
  await expect.poll(() => isOpen(page)).toBe(false);
  await file.locator('summary').click({ position: { x: 20, y: 12 } });
  await expect.poll(() => isOpen(page)).toBe(true);
  await expect(box).toBeChecked();
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).not.toBeChecked();
  await expect(seen).toHaveAttribute('data-seen', '0');
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
  await expect.poll(() => isOpen(page)).toBe(false);

  // Un seguimiento que vuelve a tocar el README: abierto, sin marcar y con el aviso.
  await page.getByTestId('crew-follow-up-input').fill('Add one more line to the README.');
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  await openChanges(page, task.id);
  await expect(file).toHaveAttribute('data-viewed', 'changed');
  await expect(page.getByTestId('crew-diff-changed')).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(seen).toHaveAttribute('data-seen', '0');
  expect(await isOpen(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('crew-viewed-changed-1280-light.png') });
  await box.click();
  await expect(file).toHaveAttribute('data-viewed', 'viewed');
  await expect(page.getByTestId('crew-diff-changed')).toHaveCount(0);
  await ctx.close();

  // A 390, en oscuro y en los cinco aspectos: la cabecera baja de línea sin correr la página y el checkbox se toca bien.
  // Otro navegador (contexto nuevo): lo visto se guarda por navegador, así que acá el archivo arranca sin marcar.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  for (const look of LOOKS) {
    await ok(phone.request.put('/api/profile/look', { data: { look } }));
    await openChanges(p, task.id);
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const label = p.locator('.cw-diff-viewed').first();
    const b = await label.boundingBox();
    expect(b!.height).toBeGreaterThanOrEqual(40);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (look === 'current') {
      const pick = p.getByTestId('crew-diff-viewed').first();
      await expect(pick).not.toBeChecked();
      expect(await isOpen(p)).toBe(true);
      await settle(p);
      await check(p, 'crew diff viewed 390 dark', { tap: true });
      await p.screenshot({ path: test.info().outputPath('crew-viewed-390-dark-open.png') });
      await pick.click();
      await expect(pick).toBeChecked();
      await expect.poll(() => isOpen(p)).toBe(false);
      await p.screenshot({ path: test.info().outputPath('crew-viewed-390-dark-folded.png') });
      await pick.click();
      await expect(pick).not.toBeChecked();
      await expect.poll(() => isOpen(p)).toBe(true);
    }
  }
  await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
  await phone.close();
});
