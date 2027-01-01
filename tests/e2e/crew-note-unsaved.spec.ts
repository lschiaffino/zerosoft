import { expect, test } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: una nota del diff que estás escribiendo no se pierde por accidente. Con algo escrito sin guardar, el primer Esc
 * avisa y el segundo descarta; el + de otra línea no reemplaza la nota abierta. Sin nada escrito (o sin cambios), Esc
 * cierra de una, y Cancelar descarta de una. Con el corredor falso: el diff tiene líneas 1 a 3 de contexto y 4 a 7
 * agregadas. Una persona propia (cookie zs_e2e_as), porque el aspecto se cambia por perfil.
 */
test.setTimeout(300_000);

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

test('una nota a medio escribir: Esc avisa antes de descartar y otra línea no la reemplaza', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-unsaved-${tag}@crew-unsaved-e2e.test`;
  const repo = 'acme/unsaved';
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = ctx.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Crew unsaved', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: [repo] } }));
  const { task } = await ok<{ task: { id: string } }>(
    r.post('/api/crew/tasks', { data: { repo, title: `Crew unsaved ${tag}`, prompt: 'Add a getting started section to the README.' } }),
  );
  await expect
    .poll(async () => ((await (await r.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 90_000 })
    .toBe('done');

  await setTheme(ctx, baseURL!, 'light');
  const page = await ctx.newPage();
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible();
  const adds = page.getByTestId('crew-note-add');
  const form = page.getByTestId('crew-note-form');
  const input = page.getByTestId('crew-note-input');
  const warn = page.getByTestId('crew-note-warn');
  const lines = page.getByTestId('crew-note-lines');

  // Sin nada escrito, Esc cierra de una y el foco vuelve al +.
  await adds.nth(2).click();
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(adds.nth(2)).toBeFocused();

  // Con algo escrito, el primer Esc deja la nota abierta con lo escrito y avisa; seguir escribiendo saca el aviso.
  await adds.nth(2).click();
  await input.fill('Say which Node version');
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(1);
  await expect(input).toHaveValue('Say which Node version');
  await expect(warn).toHaveAttribute('data-warn', 'esc');
  await expect(warn).toContainText('Esc again');
  await page.screenshot({ path: test.info().outputPath('crew-note-esc-1280-light.png') });
  await input.press('End');
  await input.pressSequentially('.');
  await expect(warn).not.toHaveAttribute('data-warn', /.+/);

  // El + de otra línea no la reemplaza: sigue en la línea 3, con el texto, el foco y el aviso.
  await adds.nth(5).click();
  await expect(form).toHaveCount(1);
  await expect(lines).toHaveAttribute('data-from', '3');
  await expect(input).toHaveValue('Say which Node version.');
  await expect(input).toBeFocused();
  await expect(warn).toHaveAttribute('data-warn', 'busy');
  // El + de la misma línea solo devuelve el foco, sin aviso.
  await adds.nth(2).click();
  await expect(warn).not.toHaveAttribute('data-warn', /.+/);
  await expect(input).toBeFocused();
  // Shift + clic sigue armando el rango.
  await adds.nth(4).click({ modifiers: ['Shift'] });
  await expect(lines).toHaveAttribute('data-to', '5');
  await expect(input).toHaveValue('Say which Node version.');

  // El segundo Esc descarta.
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(warn).toHaveAttribute('data-warn', 'esc');
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('crew-note')).toHaveCount(0);

  // Guardada y abierta sin cambios: Esc cierra de una. Con cambios, avisa, y Cancelar descarta de una.
  await adds.nth(1).click();
  await input.fill('Keep it short.');
  await input.press('Control+Enter');
  await expect(page.getByTestId('crew-note')).toHaveCount(1);
  await page.getByTestId('crew-note-edit').click();
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await page.getByTestId('crew-note-edit').click();
  await input.fill('Keep it shorter.');
  await page.keyboard.press('Escape');
  await expect(warn).toHaveAttribute('data-warn', 'esc');
  await page.getByTestId('crew-note-cancel').click();
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('crew-note')).toContainText('Keep it short.');

  // A 390, en oscuro y en los cinco aspectos: el aviso entra sin scroll de costado y los botones miden 40 px.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(phone, baseURL!, 'dark');
  const p = await phone.newPage();
  try {
    for (const look of LOOKS) {
      await ok(phone.request.put('/api/profile/look', { data: { look } }));
      await p.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await p.getByTestId('crew-tab-changes').tap();
      await p.getByTestId('crew-note-add').nth(3).tap();
      await p.getByTestId('crew-note-input').fill('Half a thought');
      await p.getByTestId('crew-note-add').nth(5).tap();
      await expect(p.getByTestId('crew-note-warn')).toHaveAttribute('data-warn', 'busy');
      expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      for (const b of [p.getByTestId('crew-note-cancel'), p.getByTestId('crew-note-save')]) {
        expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      }
      if (look === 'current') {
        await p.getByTestId('crew-note-form').scrollIntoViewIfNeeded();
        await settle(p);
        await p.screenshot({ path: test.info().outputPath('crew-note-busy-390-dark.png') });
        await check(p, 'crew note unsaved 390 dark', { tap: true });
      }
      await p.getByTestId('crew-note-cancel').tap();
    }
  } finally {
    await ok(phone.request.put('/api/profile/look', { data: { look: 'current' } }));
    await phone.close();
    await ctx.close();
  }
});
