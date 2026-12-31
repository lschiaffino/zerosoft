import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Atrás del navegador (botón, gesto, Alt+←) desde un issue vuelve a la lista
 * con el issue que se abrió a la vista y marcado, igual que Esc (como Linear).
 * Antes la lista volvía arriba de todo y sin cursor.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function teamWithIssues(request: APIRequestContext, n: number) {
  const p = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Atrás ${uid()}` } }));
  for (let i = 1; i <= n; i++) {
    await ok(request.post(`/api/track/projects/${p.id}/issues`, { data: { title: `Back row ${String(i).padStart(2, '0')}` } }));
  }
  return p.id;
}

/**
 * Registro de lo que pasa al volver (solo para el mensaje si falla): cuántos popstate hubo, si alguna fila
 * llegó a marcarse, y si la lista volvió a mostrar el esqueleto de carga después de tener filas.
 */
const RECORD = `(() => {
  const log = (window.__backLog = { pops: 0, marked: 0, unmarked: 0, skeletonAfterRows: 0 });
  window.addEventListener('popstate', () => { log.pops++; }, true);
  let hadRows = false;
  new MutationObserver((muts) => {
    if (document.querySelector('[data-issue-row]')) hadRows = true;
    else if (hadRows && document.querySelector('.track-list-loading')) { log.skeletonAfterRows++; hadRows = false; }
    for (const m of muts) {
      if (m.type !== 'attributes' || !(m.target instanceof HTMLElement) || !m.target.hasAttribute('data-issue-row')) continue;
      const was = (m.oldValue || '').split(' ').includes('is-kb-active');
      const is = m.target.classList.contains('is-kb-active');
      if (is && !was) log.marked++;
      if (was && !is) log.unmarked++;
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
})()`;

/** Dónde quedó la fila: si falla, el mensaje dice si estaba marcada, dónde y cuánto se había bajado. */
async function rowState(page: Page, title: string) {
  return page.evaluate((t) => {
    const row = [...document.querySelectorAll<HTMLElement>('[data-issue-row]')].find((r) => r.textContent?.includes(t));
    const r = row?.getBoundingClientRect();
    return {
      inView: !!r && r.bottom > 0 && r.top < window.innerHeight,
      active: !!row?.classList.contains('is-kb-active'),
      top: r ? Math.round(r.top) : null,
      scrollY: Math.round(window.scrollY),
      innerHeight: window.innerHeight,
      log: (window as unknown as { __backLog?: unknown }).__backLog ?? null,
    };
  }, title);
}

async function inViewport(page: Page, title: string) {
  let last = {};
  await expect
    .poll(async () => {
      const s = await rowState(page, title);
      last = s;
      return s.inView && s.active;
    }, { message: `row "${title}" marked and in view`, timeout: 8_000 })
    .toBe(true)
    .catch((e: Error) => {
      throw new Error(`${e.message}\nstate: ${JSON.stringify(last)}`);
    });
  const row = page.locator('[data-issue-row]', { hasText: title }).first();
  await expect(row).toBeInViewport();
  await expect(row).toHaveClass(/is-kb-active/);
}

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 720, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 780, scheme: 'dark' as const },
]) {
  test(`Atrás desde un issue vuelve a la fila que se abrió (${vp.name})`, async ({ page, request }) => {
    const teamId = await teamWithIssues(request, 36);
    await page.addInitScript(RECORD);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.goto(`/en/app/track/team/${teamId}`);
    // La primera vez, next dev compila la página: más margen.
    await expect(page.locator('[data-issue-row]')).toHaveCount(36, { timeout: 120_000 });

    // La última creada queda al fondo de la lista: hay que bajar para verla.
    const link = page.getByRole('link', { name: 'Back row 36', exact: true });
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeInViewport();
    await link.click();
    await expect(page).toHaveURL(/\/app\/track\/issues?\//, { timeout: 120_000 });
    await expect(page.getByTestId('track-issue-title')).toBeVisible({ timeout: 60_000 });

    await page.goBack();
    await expect(page).toHaveURL(/\/app\/track\/team\//);
    await inViewport(page, 'Back row 36');
    await shot(page, `track-back-restore-${vp.name}`);
  });
}
