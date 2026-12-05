import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * La cabecera de la lista de Lines e Inbox en el teléfono (390), en cada aspecto, claro y oscuro:
 * - el buscador se ve: su fondo se distingue del panel, o tiene borde o sombra (en Líquido claro era vidrio blanco sin
 *   borde sobre el panel blanco: no se veía el campo, ni en Lines ni en Inbox);
 * - en Inbox las pestañas son una lista ("Go to") justo debajo del buscador: tenía el fondo de los campos de la app
 *   (negro en oscuro) dentro del panel de WhatsApp; ahora tiene la misma cara que el buscador, y sigue abriendo las vistas.
 * Cuenta propia: el aspecto se cambia en la cuenta y no toca al resto. Una línea falsa en Lines, sin chats.
 */

test.describe.configure({ timeout: 420_000 });

ownWorkspace('inbox-looks-mobile-views');

const viewList = (page: Page) => page.getByRole('combobox', { name: 'Go to' });

type Face = { bg: string; border: string; shadow: string; panel: string };

/** Fondo, borde y sombra del campo, y el fondo opaco del primer contenedor que lo tiene (el panel de la lista). */
function face(el: Element): Face {
  const s = getComputedStyle(el);
  let panel = 'rgb(0, 0, 0)';
  for (let p = el.parentElement; p; p = p.parentElement) {
    const bg = getComputedStyle(p).backgroundColor;
    const a = bg.match(/[\d.]+/g)?.[3];
    if (bg !== 'transparent' && (a === undefined || Number(a) >= 0.99)) {
      panel = bg;
      break;
    }
  }
  return { bg: s.backgroundColor, border: s.borderTopWidth, shadow: s.boxShadow, panel };
}

/** El campo se distingue del panel: borde, sombra, o su fondo (compuesto sobre el panel) difiere en al menos 6 puntos. */
function visible(f: Face): boolean {
  if (parseFloat(f.border) > 0 || f.shadow !== 'none') return true;
  const [r, g, b, a = 1] = (f.bg.match(/[\d.]+/g) ?? []).map(Number);
  const [pr, pg, pb] = (f.panel.match(/[\d.]+/g) ?? []).map(Number);
  const mix = (c: number, p: number) => c * a + p * (1 - a);
  return Math.abs(mix(r, pr) - pr) + Math.abs(mix(g, pg) - pg) + Math.abs(mix(b, pb) - pb) >= 6;
}

test('Lines e Inbox a 390: el buscador se ve y la lista de vistas de Inbox tiene su cara, en cada aspecto, claro y oscuro', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const baseURL = test.info().project.use.baseURL as string;
  // Una línea falsa conectada: Lines muestra la lista (vacía) con su buscador.
  const created = await page.request.post('/api/groups/numbers', { data: { provider: 'fake', name: 'Ventas' } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await page.request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await page.request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  await page.setViewportSize({ width: 390, height: 844 });
  const problems: string[] = [];
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['dark', 'light'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        const tag = `${look}/${theme}`;

        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const linesSearch = page.getByRole('searchbox', { name: 'Search chats and messages' });
        await expect(linesSearch).toBeVisible({ timeout: 45_000 });
        const lf = await linesSearch.evaluate(face);
        if (!visible(lf)) problems.push(`${tag} Lines: search ${JSON.stringify(lf)}`);

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        const search = page.getByRole('searchbox', { name: 'Search chats and messages' });
        await expect(viewList(page)).toBeVisible({ timeout: 45_000 });
        await expect(search).toBeVisible();
        const [v, s] = [await viewList(page).evaluate(face), await search.evaluate(face)];
        if (!visible(s)) problems.push(`${tag} Inbox: search ${JSON.stringify(s)}`);
        if (JSON.stringify(v) !== JSON.stringify(s)) problems.push(`${tag} Inbox: view list ${JSON.stringify(v)} vs search ${JSON.stringify(s)}`);
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
    // Sigue siendo la lista de vistas: elegir una la abre.
    await viewList(page).selectOption('v:archived');
    await expect(page).toHaveURL(/\/app\/inbox\/v\/archived/);
    expect(errors).toEqual([]);
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
