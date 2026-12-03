import { expect, test, type APIResponse } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * Track, ajustes del team en el aspecto Retro: la barra de título (encabezado del drawer) no se achica
 * con un cuerpo largo y el título "Team settings" queda entero dentro de la barra y de la pantalla.
 * Claro y oscuro, 1280 y 390, en cada pestaña; sin scroll lateral y Esc cierra.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test('Track en Retro: el título de los ajustes del team queda entero en claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(400_000);
  const team = await ok<{ id: string }>(
    request.post('/api/track/projects', {
      data: { name: `Retro team ${uid()}` },
    }),
  );
  // Muchos labels del team: la pestaña Labels queda más alta que la pantalla (con un cuerpo largo la barra se achicaba).
  for (let i = 0; i < 30; i++)
    await ok(
      request.post('/api/track/labels', {
        data: { name: `Retro ${i} ${uid()}`, projectId: team.id },
      }),
    );
  await ok(request.put('/api/profile/look', { data: { look: 'retro' } }));
  try {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const label = `${theme} ${phone ? 390 : 1280}`;
        const ctx = await browser.newContext({
          baseURL,
          viewport: phone ? PHONE : { width: 1280, height: 860 },
          ...(phone ? { hasTouch: true, isMobile: true } : {}),
        });
        await setTheme(ctx, baseURL!, theme);
        const page = await ctx.newPage();
        await page.goto(`/en/app/track/team/${team.id}`, {
          waitUntil: 'networkidle',
        });
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', 'retro');
        const drawer = page.getByTestId('track-project-drawer');
        // Un clic antes de que la página hidrate se pierde: se repite hasta que el drawer abre.
        await expect(async () => {
          if (!(await drawer.isVisible())) await page.getByTestId('track-project-settings').click();
          await expect(drawer).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 90_000 });
        const heading = drawer.getByRole('heading', { level: 2 }).first();
        for (const tab of ['general', 'labels', 'statuses', 'templates', 'integrations']) {
          await drawer.getByTestId(`track-settings-tab-${tab}`).click();
          await expect(drawer.getByTestId(`track-settings-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
          // Los 30 del team (y los generales que haya en la base).
          if (tab === 'labels') {
            await expect
              .poll(() => drawer.getByTestId('track-label-row').count(), {
                timeout: 60_000,
              })
              .toBeGreaterThanOrEqual(30);
            // En el teléfono los colores del label nuevo (40px cada uno con el dedo) bajan de línea y no pasan
            // del borde derecho del campo del nombre, que ocupa todo el ancho del formulario.
            if (phone) {
              const colors = await drawer.getByRole('tabpanel').getByRole('radiogroup').boundingBox();
              const input = await drawer.getByTestId('track-label-new').boundingBox();
              const right = (b: { x: number; width: number } | null) => (b ? b.x + b.width : Infinity);
              const last = await drawer.getByRole('tabpanel').getByRole('radiogroup').getByRole('radio').last().boundingBox();
              expect(Math.max(right(colors), right(last)), `${label}: los colores se salen del panel`).toBeLessThanOrEqual(right(input) + 0.5);
            }
          }
          const geo = await heading.evaluate((h) => {
            const bar = h.closest('.ui-drawer-head')!;
            const t = h.getBoundingClientRect();
            const b = bar.getBoundingClientRect();
            return {
              t: { top: t.top, bottom: t.bottom },
              b: { top: b.top, bottom: b.bottom },
              clipped: bar.scrollHeight - bar.clientHeight,
              vh: window.innerHeight,
            };
          });
          // La barra mide lo que su contenido: nada desborda ni queda tapado arriba.
          expect(geo.clipped, `${label} ${tab}: la barra de título se achicó`).toBeLessThanOrEqual(1);
          expect(geo.t.top, `${label} ${tab}: el título sale por arriba de la barra`).toBeGreaterThanOrEqual(geo.b.top);
          expect(geo.t.bottom, `${label} ${tab}: el título sale por abajo de la barra`).toBeLessThanOrEqual(geo.b.bottom + 0.5);
          expect(geo.t.top, `${label} ${tab}: el título queda fuera de la pantalla`).toBeGreaterThanOrEqual(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${label} ${tab}: scroll lateral`).toBeLessThanOrEqual(1);
        }
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await ctx.close();
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
