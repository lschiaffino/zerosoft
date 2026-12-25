import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track › Search (como la búsqueda de Linear): issues por ID, título, descripción o comentarios, con el texto
 * que coincide a la vista. / la abre desde una página sin lista, ⌘K la ofrece, Enter busca y J/K recorren.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

/** La página en los cinco aspectos, claro y oscuro: sin scroll lateral, y una captura de cada uno. */
async function looks(page: Page, name: string, check?: (label: string) => Promise<void>) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${look} ${scheme}`).toBeLessThanOrEqual(1);
      await check?.(`${look} ${scheme}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string };

/** Tres issues que comparten una palabra única: en el título, en la descripción y en un comentario. */
async function seed(request: APIRequestContext) {
  const word = `zq${uid()}${uid()}`;
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Search ${uid()}` } }));
  const issue = (title: string, description?: string) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title, ...(description ? { description } : {}) } }));
  const byTitle = await issue(`El ${word} tarda al exportar`);
  const byBody = await issue('Error al guardar', `Pasos:\n\n1. Abrir la factura\n2. Guardar\n\nEn el log aparece ${word} y la página queda en blanco.`);
  const byComment = await issue('Página lenta');
  await ok(request.post(`/api/track/issues/${byComment.id}/comments`, { data: { body: `Me pasa lo mismo desde ayer, con ${word} en la consola.` } }));
  const none = await issue('Sin relación con la búsqueda');
  return { word, team, byTitle, byBody, byComment, none };
}

async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 2);
}

test.describe('Track: buscar issues por su texto', () => {
  test('encuentra por título, descripción y comentario, con el extracto; Enter abre', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto('/en/app/track/search');
    const input = page.getByTestId('track-search-input');
    await expect(input).toBeFocused();
    await expect(page.getByTestId('track-search-hint')).toBeVisible();
    await input.fill(s.word.toUpperCase());
    await input.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app/track/search\\?q=${s.word.toUpperCase()}`));
    const hits = page.getByTestId('track-search-hit');
    await expect(hits).toHaveCount(3);
    await expect(page.locator(`a[href$="/app/track/issues/${s.none.id}"]`)).toHaveCount(0);

    const hit = (id: string) => page.locator(`[data-testid="track-search-hit"][href$="/app/track/issues/${id}"]`);
    // En el título: la palabra queda marcada ahí, sin extracto aparte.
    await expect(hit(s.byTitle.id)).toHaveAttribute('data-match', 'title');
    await expect(hit(s.byTitle.id).locator('mark')).toHaveText(s.word);
    await expect(hit(s.byTitle.id).getByTestId('track-search-excerpt')).toHaveCount(0);
    // En la descripción y en un comentario: el extracto dice dónde y marca la palabra.
    await expect(hit(s.byBody.id)).toHaveAttribute('data-match', 'description');
    await expect(hit(s.byBody.id).getByTestId('track-search-excerpt')).toContainText('En el log aparece');
    await expect(hit(s.byBody.id).locator('mark')).toHaveText(s.word);
    await expect(hit(s.byComment.id)).toHaveAttribute('data-match', 'comment');
    await expect(hit(s.byComment.id).getByTestId('track-search-excerpt')).toContainText('Me pasa lo mismo');
    await expect(page.getByTestId('track-search-count')).toContainText('3');
    await shot(page, 'track-search-results');

    // J baja por los resultados, K sube, / vuelve al campo y Enter abre el que tiene el foco.
    await blur(page);
    await page.keyboard.press('j');
    await expect(hits.nth(0)).toBeFocused();
    await page.keyboard.press('j');
    await expect(hits.nth(1)).toBeFocused();
    await page.keyboard.press('k');
    await expect(hits.nth(0)).toBeFocused();
    await page.keyboard.press('/');
    await expect(input).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(hits.nth(0)).toBeFocused();
    const firstId = (await hits.nth(0).getAttribute('href'))!.split('/').pop()!;
    await page.keyboard.press('Enter');
    await expect(page.locator(`[data-track-issue-id="${firstId}"]`)).toBeVisible();
  });

  test('el ID lleva al issue, sin resultados lo dice, y una letra sola no busca', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto(`/en/app/track/search?q=${encodeURIComponent(s.byBody.identifier)}`);
    const hits = page.getByTestId('track-search-hit');
    await expect(hits.first()).toHaveAttribute('data-match', 'identifier');
    await expect(hits.first()).toHaveAttribute('href', new RegExp(`/app/track/issues/${s.byBody.id}$`));
    // El campo trae lo buscado (un link a una búsqueda se puede seguir editando).
    await expect(page.getByTestId('track-search-input')).toHaveValue(s.byBody.identifier);

    await page.goto(`/en/app/track/search?q=${encodeURIComponent(`nada-${uid()}-${uid()}`)}`);
    await expect(hits).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /No issues match/ })).toBeVisible();

    await page.goto('/en/app/track/search?q=a');
    await expect(page.getByTestId('track-search-hint')).toBeVisible();
    await expect(hits).toHaveCount(0);
  });

  test('varias palabras en cualquier orden, repartidas entre el título y el texto; comillas para la frase', async ({ page, request }) => {
    const s = await seed(request);
    const hits = page.getByTestId('track-search-hit');
    const hit = (id: string) => page.locator(`[data-testid="track-search-hit"][href$="/app/track/issues/${id}"]`);
    const run = async (q: string) => {
      await page.goto(`/en/app/track/search?q=${encodeURIComponent(q)}`);
      await expect(page.getByTestId('track-search-input')).toHaveValue(q);
    };
    // Dos palabras del título, al revés de como están escritas.
    await run(`exportar ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(s.byTitle.id)).toHaveAttribute('data-match', 'title');
    // Una del título y otra de la descripción: el extracto muestra la de la descripción.
    await run(`guardar ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(s.byBody.id)).toHaveAttribute('data-match', 'description');
    await expect(hit(s.byBody.id).getByTestId('track-search-excerpt').locator('mark')).toHaveText(s.word);
    // Una del título y otra de un comentario.
    await run(`lenta ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(s.byComment.id)).toHaveAttribute('data-match', 'comment');
    // Entre comillas se busca la frase tal cual: en ese orden no está.
    await run(`"exportar ${s.word}"`);
    await expect(hits).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /No issues match/ })).toBeVisible();

    // La búsqueda de una lista usa las mismas palabras.
    await page.goto(`/en/app/track/team/${s.team.id}`);
    await expect(page.locator(`[data-issue-key="${s.byTitle.id}"]`).first()).toBeVisible();
    await page.getByTestId('track-search').fill(`exportar ${s.word}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(1);
    await expect(page.locator(`tr[data-issue-key="${s.byTitle.id}"]`)).toBeVisible();
  });

  test('sin distinguir acentos ni mayúsculas: en Search y en la búsqueda de la lista', async ({ page, request }) => {
    const s = await seed(request);
    const mk = (title: string, description?: string) =>
      ok<Issue>(request.post(`/api/track/projects/${s.team.id}/issues`, { data: { title, ...(description ? { description } : {}) } }));
    const accented = await mk(`Migración ${s.word} del ÑANDÚ`);
    const inBody = await mk(`Otro ${s.word}`, 'Falla la autenticación al volver.');
    const hits = page.getByTestId('track-search-hit');
    const hit = (id: string) => page.locator(`[data-testid="track-search-hit"][href$="/app/track/issues/${id}"]`);
    const run = async (q: string) => {
      await page.goto(`/en/app/track/search?q=${encodeURIComponent(q)}`);
      await expect(page.getByTestId('track-search-input')).toHaveValue(q);
    };
    // Sin acento encuentra el título acentuado, y lo marca como está escrito.
    await run(`migracion ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(accented.id).locator('mark')).toHaveText('Migración');
    await run(`nandu ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(accented.id)).toBeVisible();
    // En la descripción.
    await run(`AUTENTICACION ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(inBody.id).getByTestId('track-search-excerpt').locator('mark')).toHaveText('autenticación');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-search-accents.png` });

    // La búsqueda de la lista, igual.
    await page.goto(`/en/app/track/team/${s.team.id}`);
    await expect(page.locator(`[data-issue-key="${accented.id}"]`).first()).toBeVisible();
    await page.getByTestId('track-search').fill('migracion ñandu');
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(1);
    await expect(page.locator(`tr[data-issue-key="${accented.id}"]`)).toBeVisible();
  });

  test('errores de tipeo: sin nada tal cual muestra los parecidos y lo dice; con resultados exactos no', async ({ page, request }) => {
    const s = await seed(request);
    const hits = page.getByTestId('track-search-hit');
    const hit = (id: string) => page.locator(`[data-testid="track-search-hit"][href$="/app/track/issues/${id}"]`);
    const run = async (q: string) => {
      await page.goto(`/en/app/track/search?q=${encodeURIComponent(q)}`);
      await expect(page.getByTestId('track-search-input')).toHaveValue(q);
    };
    // Dos letras al revés en una palabra del título: lo encuentra, lo marca como está escrito y avisa.
    await run(`exportra ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(s.byTitle.id).locator('mark')).toHaveText('exportar');
    await expect(page.getByTestId('track-search-fuzzy')).toContainText('one typo');
    await shot(page, 'track-search-typo');
    // Una letra de menos, en la descripción.
    await run(`fatura ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(hit(s.byBody.id).getByTestId('track-search-excerpt').locator('mark')).toHaveText('factura');
    // Con resultados tal cual no hay aviso.
    await run(`exportar ${s.word}`);
    await expect(hits).toHaveCount(1);
    await expect(page.getByTestId('track-search-fuzzy')).toHaveCount(0);
    // Dos errores: nada, y el vacío explica la regla.
    await run(`exprotra ${s.word}`);
    await expect(hits).toHaveCount(0);
    await expect(page.getByText(/can have one typo/)).toBeVisible();
    // A 390 en oscuro el aviso entra sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await run(`exportra ${s.word}`);
    await expect(page.getByTestId('track-search-fuzzy')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await shot(page, 'track-search-typo-390-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 720 });

    // La búsqueda de una lista filtra tal cual, como en Linear.
    await page.goto(`/en/app/track/team/${s.team.id}`);
    await expect(page.locator(`[data-issue-key="${s.byTitle.id}"]`).first()).toBeVisible();
    await page.getByTestId('track-search').fill(`exportra ${s.word}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(0);
  });

  test('los cinco aspectos, claro y oscuro: resultados con su extracto marcado, a 1280 y a 390', async ({ page, request }) => {
    test.setTimeout(180_000);
    const s = await seed(request);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/en/app/track/search?q=${encodeURIComponent(s.word)}`);
    await expect(page.getByTestId('track-search-hit')).toHaveCount(3);
    const mark = page.getByTestId('track-search-hit').first().locator('mark');
    // Lo marcado se distingue del texto de al lado en todos los aspectos (no queda del mismo color que el fondo).
    const readable = async (label: string) => {
      const c = await mark.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, fg: cs.color, weight: cs.fontWeight, deco: cs.textDecorationLine };
      });
      expect(c.fg, label).not.toBe(c.bg);
      expect(c.bg !== 'rgba(0, 0, 0, 0)' || Number(c.weight) >= 600 || c.deco.includes('underline'), `${label} ${JSON.stringify(c)}`).toBeTruthy();
    };
    await looks(page, 'track-search-1280', readable);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('track-search-hit')).toHaveCount(3);
    await looks(page, 'track-search-390', readable);
  });

  test('/ abre Search desde una página sin lista, y en una lista sigue enfocando su búsqueda', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto(`/en/app/track/issues/${s.byTitle.id}`);
    await expect(page.locator(`[data-track-issue-id="${s.byTitle.id}"]`)).toBeVisible();
    await expect(async () => {
      await blur(page);
      await page.keyboard.press('/');
      await expect(page).toHaveURL(/\/app\/track\/search$/, { timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByTestId('track-search-input')).toBeFocused();

    await page.goto(`/en/app/track/team/${s.team.id}`);
    await expect(page.locator(`[data-issue-key="${s.byTitle.id}"]`).first()).toBeVisible();
    await blur(page);
    await page.keyboard.press('/');
    await expect(page.getByTestId('track-search')).toBeFocused();
    await expect(page).toHaveURL(/\/app\/track\/team\//);
  });

  test('⌘K ofrece buscar en descripciones y comentarios', async ({ page }) => {
    await page.goto('/en/app/track/my-tasks');
    await expect(page.getByTestId('track-my-tabs')).toBeVisible();
    await blur(page);
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('.cmdk');
    await expect(palette).toBeVisible();
    await page.keyboard.type('descriptions and comm');
    await palette.getByRole('option', { name: /Search issue descriptions and comments/ }).click();
    await expect(page).toHaveURL(/\/app\/track\/search$/);
  });

  test('a 390 px en oscuro: sin scroll lateral, campo y botón de 40 px, resultados tocables', async ({ browser, request, baseURL }) => {
    const s = await seed(request);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', baseURL });
    const page = await ctx.newPage();
    await page.goto(`/en/app/track/search?q=${s.word}`);
    await expect(page.getByTestId('track-search-hit')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    for (const id of ['track-search-input', 'track-search-submit']) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.height, id).toBeGreaterThanOrEqual(40);
    }
    const hit = await page.getByTestId('track-search-hit').first().boundingBox();
    expect(hit!.height).toBeGreaterThanOrEqual(44);
    await shot(page, 'track-search-390-dark');
    await ctx.close();
  });
});
