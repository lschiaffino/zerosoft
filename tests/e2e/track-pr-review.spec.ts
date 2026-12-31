import { createHmac } from 'crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * Track › revisar un pull request vinculado desde el issue (como Diffs de Linear). Un PR firmado por el webhook de
 * GitHub queda vinculado al issue; "Revisar cambios" abre el diff con las reviews y los comentarios que ya tiene, se
 * comenta una línea y se manda la review con la cuenta de GitHub de la persona en Fleet (FLEET_FAKE=1: GitHub falso,
 * lib/track-pr-review-fake.ts). Sin cuenta de Fleet, o con un token sin escritura, el error lo dice y lleva a Fleet.
 * Cada test usa un workspace propio (la config de GitHub y el aspecto son del workspace y de la persona). Selectores
 * por testid, rol y data-*, nunca por texto visible.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Capturas de la vista dividida para mirarlas (en el CI van al artefacto e2e-results). */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una persona nueva con su workspace (la config de GitHub de Track es del workspace). */
async function freshPage(browser: Browser, baseURL: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `pr-review-${uid()}@darwin-e2e.io`, url: baseURL }]);
  const page = await ctx.newPage();
  await ok(page.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'PR review', locale: 'en' } }));
  return page;
}

async function connectFleet(request: APIRequestContext, token: string): Promise<string> {
  const { connection } = await ok<{ connection: { id: string } }>(request.post('/api/fleet/connections', { data: { kind: 'github', token, repos: ['acme/e2e'] } }));
  return connection.id;
}

/** Un issue con un PR abierto vinculado por la rama (webhook firmado, como lo manda GitHub). Devuelve el issue y el vínculo. */
async function issueWithPr(request: APIRequestContext) {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Review ${uid()}` } }));
  const created = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Login loop ${uid()}` } }));
  const issue = await ok<{ id: string; identifier: string }>(request.get(`/api/track/issues/${created.id}`));
  const conf = await ok<{ secret: string; config: { id: string } }>(request.put('/api/track/github', { data: { repos: ['acme/e2e'], regenerateSecret: true } }));
  const repo = { name: 'e2e', full_name: 'acme/e2e', private: true, owner: { login: 'acme' } };
  const raw = JSON.stringify({
    action: 'opened',
    number: 7,
    pull_request: {
      number: 7,
      html_url: 'https://github.com/acme/e2e/pull/7',
      state: 'open',
      title: 'Fix login redirect loop',
      body: '',
      draft: false,
      merged: false,
      head: { ref: `octocat/${issue.identifier.toLowerCase()}-fix-login`, sha: '6dcb09b5b57875f334f61aebed695e2e4193db5e', repo },
      base: { ref: 'main', repo },
      user: { login: 'octocat' },
      author_association: 'MEMBER',
    },
    repository: repo,
    sender: { login: 'octocat' },
  });
  await ok(
    request.post(`/api/track/github/webhook/${conf.config.id}`, {
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-github-delivery': uid(),
        'x-hub-signature-256': `sha256=${createHmac('sha256', conf.secret).update(raw).digest('hex')}`,
      },
      data: raw,
    }),
  );
  const gh = await ok<{ rows: Array<{ id: string; kind: string }> }>(request.get(`/api/track/issues/${issue.id}/github`));
  const link = gh.rows.find((r) => r.kind === 'pr');
  expect(link, 'el PR quedó vinculado').toBeTruthy();
  return { issue, linkId: link!.id };
}

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('revisar el PR desde el issue: diff, comentario en una línea, aprobar; errores de Fleet', async ({ browser, baseURL }) => {
  const page = await freshPage(browser, baseURL!);
  try {
    const { issue } = await issueWithPr(page.request);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const panel = page.getByTestId('track-issue-github');
    const dialog = page.getByTestId('track-pr-review');

    // Sin cuenta de GitHub en Fleet: el error lo dice y lleva a los ajustes de Fleet. Esc cierra.
    await panel.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-review-error')).toHaveAttribute('data-error', 'github_not_connected');
    await expect(dialog.locator('a[href$="/app/fleet/settings"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Con un token de solo lectura se ve el diff, pero GitHub rechaza la review: el error lo dice.
    const readonly = await connectFleet(page.request, `fake-readonly-${uid()}`);
    await panel.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    await dialog.getByTestId('track-pr-event-APPROVE').check();
    await dialog.getByTestId('track-pr-submit').click();
    await expect(dialog.getByTestId('track-pr-submit-error')).toHaveAttribute('data-error', 'github_no_write');
    await dialog.getByTestId('track-pr-review-close').click();
    await expect(dialog).toHaveCount(0);
    await ok(page.request.delete(`/api/fleet/connections/${readonly}`));
    await connectFleet(page.request, `fake-${uid()}`);

    // El diff: dos archivos, la review y el comentario en línea que ya tenía el PR.
    await panel.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    await expect(dialog.getByTestId('track-pr-review-item')).toHaveCount(1);
    await expect(dialog.getByTestId('track-pr-comment')).toHaveCount(1);
    await expect(dialog.getByTestId('track-pr-draft-count')).toBeVisible();

    // Comentar una línea nueva: el + del margen abre el comentario; Esc lo cierra sin cerrar la revisión.
    const file = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"]');
    const line = file.locator('tr[data-line="RIGHT:6"]');
    await line.hover();
    await line.getByTestId('track-pr-line-comment').click();
    await expect(dialog.getByTestId('track-pr-composer')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog.getByTestId('track-pr-composer')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await line.getByTestId('track-pr-line-comment').click();
    await dialog.getByTestId('track-pr-composer').fill('Return early here?');
    await dialog.getByTestId('track-pr-composer-add').click();
    await expect(dialog.getByTestId('track-pr-draft')).toHaveCount(1);

    // Pedir cambios sin resumen no se puede mandar; aprobar sí.
    await dialog.getByTestId('track-pr-event-REQUEST_CHANGES').check();
    await expect(dialog.getByTestId('track-pr-submit')).toBeDisabled();
    await dialog.getByTestId('track-pr-event-APPROVE').check();
    await expect(dialog.getByTestId('track-pr-submit')).toBeEnabled();

    // Con un comentario sin enviar, Esc pregunta antes de descartar; "seguir revisando" lo deja todo como estaba.
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(dialog.getByTestId('track-pr-draft')).toHaveCount(1);

    await dialog.getByTestId('track-pr-submit').click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByTestId('track-pr-review-sent')).toBeVisible();
    await expect(panel.locator('.track-gh-review.is-approved')).toHaveCount(1);

    // La review y el comentario quedaron en GitHub: al abrir de nuevo están en la lista y en la línea.
    await panel.getByTestId('track-gh-review-open').click();
    await expect(dialog.locator('[data-testid="track-pr-review-item"][data-state="approved"]')).toHaveCount(1);
    await expect(file.locator('tr[data-line="RIGHT:6"] + tr').getByTestId('track-pr-comment')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Tras recargar, la aprobación sigue en el vínculo del issue.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-issue-github').locator('.track-gh-review.is-approved')).toHaveCount(1);
  } finally {
    await page.context().close();
  }
});

test('hilos: responder, resolver y reabrir, cambio sugerido; un token de solo lectura no puede', async ({ browser, baseURL }) => {
  const page = await freshPage(browser, baseURL!);
  try {
    const { issue, linkId } = await issueWithPr(page.request);
    const readonly = await connectFleet(page.request, `fake-readonly-${uid()}`);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const panel = page.getByTestId('track-issue-github');
    const dialog = page.getByTestId('track-pr-review');
    const file = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"]');
    const conv = file.locator('tr[data-line="RIGHT:4"] + tr').getByTestId('track-pr-conv');

    // Solo lectura: el hilo se ve, sin botón de resolver; responder da el error con el link a Fleet.
    await panel.getByTestId('track-gh-review-open').click();
    await expect(conv).toHaveCount(1);
    await expect(conv.getByTestId('track-pr-resolve')).toHaveCount(0);
    await conv.getByTestId('track-pr-reply-open').click();
    await conv.getByTestId('track-pr-reply').fill('Yes, it should.');
    await conv.getByTestId('track-pr-reply-send').click();
    await expect(conv.getByTestId('track-pr-thread-error')).toHaveAttribute('data-error', 'github_no_write');
    await expect(conv.locator('a[href$="/app/fleet/settings"]')).toBeVisible();
    // Esc cierra la respuesta sin cerrar la revisión; con la respuesta vacía, el segundo Esc cierra.
    await conv.getByTestId('track-pr-reply').fill('');
    await page.keyboard.press('Escape');
    await expect(conv.getByTestId('track-pr-reply')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await ok(page.request.delete(`/api/fleet/connections/${readonly}`));
    await connectFleet(page.request, `fake-${uid()}`);

    // Responder: sale enseguida y queda en el hilo.
    await panel.getByTestId('track-gh-review-open').click();
    await expect(conv.getByTestId('track-pr-comment')).toHaveCount(1);
    await conv.getByTestId('track-pr-reply-open').click();
    await expect(conv.getByTestId('track-pr-reply')).toBeFocused();
    await conv.getByTestId('track-pr-reply').fill('Yes, it should.');
    await conv.getByTestId('track-pr-reply-send').click();
    await expect(conv.getByTestId('track-pr-comment')).toHaveCount(2);
    await expect(conv.getByTestId('track-pr-reply')).toHaveCount(0);

    // Resolver: el hilo se pliega; Mostrar lo abre; Reabrir lo deja abierto.
    await conv.getByTestId('track-pr-resolve').click();
    await expect(conv).toHaveAttribute('data-resolved', 'true');
    await expect(conv.getByTestId('track-pr-comment')).toHaveCount(0);
    await conv.getByTestId('track-pr-conv-toggle').click();
    await expect(conv.getByTestId('track-pr-conv-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(conv.getByTestId('track-pr-comment')).toHaveCount(2);
    await expect(conv.getByTestId('track-pr-resolve')).toHaveAttribute('data-action', 'unresolve');
    await conv.getByTestId('track-pr-resolve').click();
    await expect(conv).toHaveAttribute('data-resolved', 'false');
    await conv.getByTestId('track-pr-resolve').click();
    await expect(conv).toHaveAttribute('data-resolved', 'true');

    // Cambio sugerido en una línea nueva: el bloque va en el comentario y se ve como sugerencia.
    const line = file.locator('tr[data-line="RIGHT:6"]');
    await line.hover();
    await line.getByTestId('track-pr-line-comment').click();
    await dialog.getByTestId('track-pr-suggest').click();
    await expect(dialog.getByTestId('track-pr-composer')).toHaveValue(/^```suggestion\n[\s\S]*\n```$/);
    await dialog.getByTestId('track-pr-composer-add').click();
    await expect(dialog.getByTestId('track-pr-draft').getByTestId('track-pr-suggestion')).toHaveCount(1);
    await dialog.getByTestId('track-pr-submit').click();
    await expect(dialog).toHaveCount(0);

    // Al abrir de nuevo: la respuesta, el hilo resuelto y la sugerencia enviada siguen ahí (vienen de GitHub).
    await panel.getByTestId('track-gh-review-open').click();
    await expect(conv).toHaveAttribute('data-resolved', 'true');
    await conv.getByTestId('track-pr-conv-toggle').click();
    await expect(conv.getByTestId('track-pr-comment')).toHaveCount(2);
    await expect(file.locator('tr[data-line="RIGHT:6"] + tr').getByTestId('track-pr-suggestion')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // API: un hilo que no es de este PR da 404; cuerpos inválidos, 400.
    const url = `/api/track/issues/${issue.id}/github/${linkId}/review`;
    expect((await page.request.patch(url, { data: { action: 'resolve', threadId: 'PRRT_fake999' } })).status()).toBe(404);
    expect((await page.request.patch(url, { data: { action: 'resolve', threadId: 'not a node' } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { action: 'reply', commentId: 2, body: '  ' } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { action: 'merge' } })).status()).toBe(400);
  } finally {
    await page.context().close();
  }
});

test('accesos: otro workspace no ve ni revisa el PR; un vínculo de otro issue da 404; cuerpo inválido da 400', async ({ browser, baseURL }) => {
  const page = await freshPage(browser, baseURL!);
  const other = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue, linkId } = await issueWithPr(page.request);
    const url = `/api/track/issues/${issue.id}/github/${linkId}/review`;
    await ok(page.request.get(url));
    // El mismo vínculo bajo otro issue del workspace: 404.
    const team = await ok<{ id: string }>(page.request.post('/api/track/projects', { data: { name: `Other ${uid()}` } }));
    const second = await ok<{ id: string }>(page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Other issue' } }));
    expect((await page.request.get(`/api/track/issues/${second.id}/github/${linkId}/review`)).status()).toBe(404);
    // Otra persona en otro workspace, aunque tenga GitHub en Fleet: 404 al leer y al revisar.
    await connectFleet(other.request, `fake-${uid()}`);
    expect((await other.request.get(url)).status()).toBe(404);
    expect((await other.request.post(url, { data: { event: 'APPROVE' } })).status()).toBe(404);
    expect((await other.request.patch(url, { data: { action: 'reply', commentId: 2, body: 'hi' } })).status()).toBe(404);
    expect((await other.request.patch(url, { data: { action: 'resolve', threadId: 'PRRT_fake2' } })).status()).toBe(404);
    // Cuerpo inválido: 400.
    expect((await page.request.post(url, { data: { event: 'MERGE' } })).status()).toBe(400);
    expect((await page.request.post(url, { data: { event: 'REQUEST_CHANGES', body: '' } })).status()).toBe(400);
  } finally {
    await page.context().close();
    await other.context().close();
  }
});

test('la revisión en los cinco aspectos, claro y oscuro, 1280 y 390, sin scroll lateral', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue } = await issueWithPr(page.request);
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          await page.getByTestId('track-gh-review-open').click();
          const dialog = page.getByTestId('track-pr-review');
          await expect(dialog.getByTestId('track-pr-file'), where).toHaveCount(2);
          await dialog
            .locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"] tr[data-line="RIGHT:4"]')
            .getByTestId('track-pr-line-comment')
            .click();
          await expect(dialog.getByTestId('track-pr-composer'), where).toBeVisible();
          // Y la respuesta abierta en el hilo que ya tenía el PR (línea 4 de redirect.ts).
          await dialog.getByTestId('track-pr-conv').first().getByTestId('track-pr-reply-open').click();
          await expect(dialog.getByTestId('track-pr-reply'), where).toBeVisible();
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          // El diálogo entra en la pantalla y el botón de enviar se ve.
          const box = await dialog.boundingBox();
          expect(box!.x + box!.width, `${where}: el diálogo se sale`).toBeLessThanOrEqual(size.width + 1);
          // Con los comentarios abiertos (autofoco), el título, Cerrar y Enviar se ven enteros: solo scrollea el cuerpo.
          await expect(dialog.getByTestId('track-pr-submit'), where).toBeInViewport({ ratio: 1 });
          await expect(dialog.getByTestId('track-pr-review-close'), where).toBeInViewport({ ratio: 1 });
          const head = await dialog.locator('.ui-modal-head').boundingBox();
          expect(head!.y, `${where}: el título quedó arriba del diálogo`).toBeGreaterThanOrEqual(box!.y - 1);
          expect(await dialog.evaluate((d) => d.scrollTop), `${where}: el diálogo scrolleó`).toBe(0);
          await page.screenshot({ path: testInfo.outputPath(`${look}-${theme}-${size.width}.png`) });
          // Esc: el comentario, la respuesta y después la revisión.
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await expect(dialog, where).toHaveCount(0);
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('vista dividida: antes y después lado a lado, comentar el lado de antes, queda elegida; en el teléfono, unificada', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue } = await issueWithPr(page.request);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const dialog = page.getByTestId('track-pr-review');
    await page.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    // Resaltado de sintaxis por la extensión: palabras clave y strings del .ts marcados.
    const ts = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"] .track-pr-code');
    await expect(ts.locator('.tk-k').first()).toBeVisible();
    await expect(ts.locator('.tk-s').first()).toBeVisible();
    await expect(dialog.getByTestId('track-pr-view-unified')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByTestId('track-pr-split')).toHaveCount(0);

    await dialog.getByTestId('track-pr-view-split').click();
    await expect(dialog.getByTestId('track-pr-view-split')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByTestId('track-pr-split')).toHaveCount(2);
    const file = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"]');
    // La línea quitada y la que la reemplaza en la misma fila; el hilo que ya tenía el PR sigue ahí.
    const row = file.locator('tr', { has: page.locator('td[data-line="LEFT:4"]') });
    await expect(row.locator('td[data-line="RIGHT:4"]')).toHaveCount(1);
    await expect(dialog.getByTestId('track-pr-conv')).toHaveCount(1);
    // Una línea larga que no entra sigue debajo del código, no debajo del + (sangría colgante).
    const wraps = await file.locator('td.track-pr-code.is-add').evaluateAll((cells) =>
      cells.flatMap((td) => {
        const mark = td.querySelector('span[aria-hidden="true"]');
        if (!mark) return [];
        // Solo el código que sigue a la marca: el "Added:" para lectores de pantalla es un recuadro absoluto
        // recortado que en Linux queda unos px más arriba que la línea y se confundía con la primera fila.
        const range = document.createRange();
        range.setStartAfter(mark);
        range.setEnd(td, td.childNodes.length);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
        const top = mark.getBoundingClientRect().top;
        const next = rects.filter((r) => r.top > top + 4);
        if (!next.length) return [];
        return [Math.abs(Math.min(...next.map((r) => r.left)) - mark.getBoundingClientRect().right)];
      }),
    );
    expect(wraps.length, 'alguna línea agregada parte en dos a 1280').toBeGreaterThan(0);
    for (const gap of wraps) expect(gap).toBeLessThanOrEqual(1.5);
    // El contexto es una sola línea: un solo + en la fila.
    await expect(file.locator('tr', { has: page.locator('td[data-line="RIGHT:1"]') }).getByTestId('track-pr-line-comment')).toHaveCount(1);
    // Comentar el lado de antes: el + de la izquierda.
    await row.hover();
    await expect(row.getByTestId('track-pr-line-comment')).toHaveCount(2);
    await row.getByTestId('track-pr-line-comment').first().click();
    await expect(dialog.getByTestId('track-pr-composer')).toBeFocused();
    await expect(dialog.getByTestId('track-pr-suggest')).toHaveCount(0);
    await dialog.getByTestId('track-pr-composer').fill('Why was this fallback removed?');
    await dialog.getByTestId('track-pr-composer-add').click();
    await expect(dialog.getByTestId('track-pr-draft')).toHaveCount(1);
    expect(await sideScroll(page)).toBeLessThanOrEqual(1);
    await dialog.getByTestId('track-pr-draft-remove').click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // La elección queda: al volver a abrir, dividida.
    await page.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-split')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // En el teléfono no entra lado a lado: unificada y sin el selector.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    await expect(dialog.getByTestId('track-pr-view')).toHaveCount(0);
    await expect(dialog.getByTestId('track-pr-split')).toHaveCount(0);
    await expect(dialog.locator('tr[data-line="RIGHT:4"]').first()).toBeAttached();
    expect(await sideScroll(page)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Los cinco aspectos, claro y oscuro, a 1280: sin scroll lateral y el diff dentro del diálogo.
    await page.setViewportSize({ width: 1280, height: 860 });
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        const where = `${look} ${theme}`;
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
        await page.getByTestId('track-gh-review-open').click();
        await expect(dialog.getByTestId('track-pr-split'), where).toHaveCount(2);
        const box = await dialog.boundingBox();
        const table = await dialog.getByTestId('track-pr-split').first().boundingBox();
        expect(table!.x + table!.width, `${where}: la tabla se sale del diálogo`).toBeLessThanOrEqual(box!.x + box!.width + 1);
        expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
        // El código se lleva casi todo el ancho de cada lado: los números de línea son una columna angosta.
        const row = dialog.getByTestId('track-pr-split').first().locator('tr.is-pair').first();
        const ln = await row.locator('td.track-pr-ln').first().boundingBox();
        const code = await row.locator('td.track-pr-code').first().boundingBox();
        expect(code!.width, `${where}: columna de código angosta`).toBeGreaterThan(table!.width * 0.35);
        // Números de una o dos cifras: la columna mide eso, sin franja vacía antes del código.
        expect(ln!.width, `${where}: columna de números ancha`).toBeLessThan(48);
        await page.screenshot({ animations: 'disabled', path: SHOTS ? `${SHOTS}/track-pr-split-${look}-${theme}.png` : testInfo.outputPath(`split-${look}-${theme}.png`) });
        await page.keyboard.press('Escape');
        await expect(dialog, where).toHaveCount(0);
      }
    }
  } finally {
    await page.context().close();
  }
});

/** Un evento pull_request más del PR #7 (como lo manda GitHub), con la firma del webhook del workspace. */
async function prWebhook(request: APIRequestContext, identifier: string, action: string, extra: Record<string, unknown>) {
  const conf = await ok<{ secret: string; config: { id: string } }>(request.put('/api/track/github', { data: { repos: ['acme/e2e'], regenerateSecret: true } }));
  const repo = { name: 'e2e', full_name: 'acme/e2e', private: true, owner: { login: 'acme' } };
  const raw = JSON.stringify({
    action,
    number: 7,
    pull_request: {
      number: 7,
      html_url: 'https://github.com/acme/e2e/pull/7',
      state: 'open',
      title: 'Fix login redirect loop',
      body: '',
      draft: false,
      merged: false,
      head: { ref: `octocat/${identifier.toLowerCase()}-fix-login`, sha: '6dcb09b5b57875f334f61aebed695e2e4193db5e', repo },
      base: { ref: 'main', repo },
      user: { login: 'octocat' },
      author_association: 'MEMBER',
    },
    repository: repo,
    sender: { login: 'octocat' },
    ...extra,
  });
  await ok(
    request.post(`/api/track/github/webhook/${conf.config.id}`, {
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-github-delivery': uid(),
        'x-hub-signature-256': `sha256=${createHmac('sha256', conf.secret).update(raw).digest('hex')}`,
      },
      data: raw,
    }),
  );
}

test('My issues › Reviews: los PRs que piden review a tu GitHub de Fleet; sin GitHub, el link a Fleet; al revisar, sale', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    const { issue, linkId } = await issueWithPr(page.request);
    const row = page.locator(`[data-issue-id="${issue.id}"]`);
    await page.setViewportSize({ width: 1280, height: 860 });
    // Sin GitHub en Fleet: el vacío lo dice y lleva a conectarlo.
    await page.goto('/en/app/track/my-tasks?tab=reviews', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-my-tab-reviews')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('track-my-reviews-connect')).toHaveAttribute('href', /\/app\/fleet\/settings$/);
    await expect(page.getByTestId('track-list-new')).toHaveCount(0);
    // Con GitHub (octo-fake) pero sin pedido: vacío, sin el link.
    await connectFleet(page.request, `fake-${uid()}`);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-my-reviews-connect')).toHaveCount(0);
    await expect(row).toHaveCount(0);
    // Un pedido para otra persona no aparece; uno para la cuenta de Fleet, sí.
    await prWebhook(page.request, issue.identifier, 'review_requested', { requested_reviewer: { login: 'someone-else' } });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row).toHaveCount(0);
    await prWebhook(page.request, issue.identifier, 'review_requested', { requested_reviewer: { login: 'octo-fake' } });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row).toHaveCount(1);
    for (const theme of ['light', 'dark'] as const) {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        await page.goto('/en/app/track/my-tasks?tab=reviews', { waitUntil: 'networkidle' });
        await expect(row.first()).toBeVisible();
        expect(await sideScroll(page), `${theme} ${size.width}: scroll lateral`).toBeLessThanOrEqual(1);
        // La pestaña elegida (la última) se ve entera aunque la fila no entre en el teléfono.
        await expect(page.getByTestId('track-my-tab-reviews'), `${theme} ${size.width}`).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          animations: 'disabled',
          path: SHOTS ? `${SHOTS}/track-my-reviews-${theme}-${size.width}.png` : testInfo.outputPath(`my-reviews-${theme}-${size.width}.png`),
        });
      }
    }
    // Aprobado desde Track: deja de pedir review y sale de la pestaña.
    await ok(page.request.post(`/api/track/issues/${issue.id}/github/${linkId}/review`, { data: { event: 'APPROVE' } }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row).toHaveCount(0);
    // Por la API de la lista también (?mine=reviews).
    const list = await ok<{ rows: Array<{ id: string }> }>(page.request.get('/api/track/issues?mine=reviews'));
    expect(list.rows.some((r) => r.id === issue.id)).toBe(false);
  } finally {
    await page.context().close();
  }
});

test('mergear desde el issue: elegir la forma, confirmar, queda mergeado; conflictos y token sin permiso', async ({ browser, baseURL }) => {
  const page = await freshPage(browser, baseURL!);
  const conflict = await freshPage(browser, baseURL!);
  const readonly = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue, linkId } = await issueWithPr(page.request);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const dialog = page.getByTestId('track-pr-review');
    await page.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-merge')).toBeVisible();
    // Las tres formas, la primera elegida; se elige squash.
    const method = dialog.getByTestId('track-pr-merge-method');
    await expect(method).toHaveValue('merge');
    // La forma y el botón, del mismo alto en la fila.
    const [mBox, bBox] = [await method.boundingBox(), await dialog.getByTestId('track-pr-merge-open').boundingBox()];
    expect(Math.abs(mBox!.height - bBox!.height)).toBeLessThanOrEqual(1);
    await method.selectOption('squash');
    // Esc en la confirmación no mergea nada y deja la revisión abierta.
    await dialog.getByTestId('track-pr-merge-open').click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('track-pr-merged')).toHaveCount(0);
    // Confirmar: mergeado, sin el formulario de la review y sin el + de las líneas.
    await dialog.getByTestId('track-pr-merge-open').click();
    await expect(confirm).toBeVisible();
    await confirm.getByTestId('confirm-dialog-confirm').click();
    await expect(dialog.getByTestId('track-pr-merged')).toBeVisible();
    await expect(dialog.getByTestId('track-pr-merge')).toHaveCount(0);
    await expect(dialog.getByTestId('track-pr-submit')).toHaveCount(0);
    await expect(dialog.getByTestId('track-pr-line-comment')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // El vínculo del issue se ve mergeado sin recargar; al volver a abrir, GitHub ya lo da por mergeado.
    await expect(page.locator('[data-testid="track-issue-github"] .track-gh-state.is-merged')).toHaveCount(1);
    await page.getByTestId('track-gh-review-open').click();
    await expect(dialog.getByTestId('track-pr-meta')).toBeVisible();
    await expect(dialog.getByTestId('track-pr-merge')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // La forma elegida queda guardada en el navegador para la próxima.
    expect(await page.evaluate(() => localStorage.getItem('zs:track-pr-merge-method'))).toBe('squash');
    // API: una forma desconocida o un sha raro, 400; mergear de nuevo, 409.
    const url = `/api/track/issues/${issue.id}/github/${linkId}/review`;
    expect((await page.request.patch(url, { data: { action: 'merge', method: 'octopus' } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { action: 'merge', method: 'squash', sha: 'zz' } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { action: 'merge', method: 'squash' } })).status()).toBe(409);

    // Con conflictos: el aviso y sin botón; a 390, sin scroll lateral.
    await connectFleet(conflict.request, `fake-conflict-${uid()}`);
    const c = await issueWithPr(conflict.request);
    await conflict.setViewportSize({ width: 390, height: 844 });
    await conflict.goto(`/en/app/track/issues/${c.issue.id}`, { waitUntil: 'networkidle' });
    await conflict.getByTestId('track-gh-review-open').click();
    const cDialog = conflict.getByTestId('track-pr-review');
    await expect(cDialog.getByTestId('track-pr-merge-blocked')).toHaveAttribute('data-reason', 'conflicts');
    await expect(cDialog.getByTestId('track-pr-merge-open')).toHaveCount(0);
    expect(await sideScroll(conflict)).toBeLessThanOrEqual(1);
    const cUrl = `/api/track/issues/${c.issue.id}/github/${c.linkId}/review`;
    expect((await conflict.request.patch(cUrl, { data: { action: 'merge', method: 'merge' } })).status()).toBe(409);

    // Un token sin escritura: el error lo dice y lleva a Fleet; el botón sigue ahí.
    await connectFleet(readonly.request, `fake-readonly-${uid()}`);
    const r = await issueWithPr(readonly.request);
    await readonly.goto(`/en/app/track/issues/${r.issue.id}`, { waitUntil: 'networkidle' });
    await readonly.getByTestId('track-gh-review-open').click();
    const rDialog = readonly.getByTestId('track-pr-review');
    await rDialog.getByTestId('track-pr-merge-open').click();
    await readonly.getByRole('alertdialog').getByTestId('confirm-dialog-confirm').click();
    const err = rDialog.getByTestId('track-pr-merge-error');
    await expect(err).toHaveAttribute('data-error', 'github_no_merge');
    await expect(err.getByRole('link')).toHaveAttribute('href', /\/app\/fleet\/settings$/);
    await expect(rDialog.getByTestId('track-pr-merge-open')).toBeEnabled();
  } finally {
    await page.context().close();
    await conflict.context().close();
    await readonly.context().close();
  }
});

test('aplicar un cambio sugerido: confirmar, commit en la rama, hilo resuelto; en los cinco aspectos; errores de la API', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue, linkId } = await issueWithPr(page.request);
    const url = `/api/track/issues/${issue.id}/github/${linkId}/review`;
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    const dialog = page.getByTestId('track-pr-review');
    await page.getByTestId('track-gh-review-open').click();
    const file = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"]');
    // Una sugerencia propia en la línea 6 (nueva), enviada como review.
    const line = file.locator('tr[data-line="RIGHT:6"]');
    await line.hover();
    await line.getByTestId('track-pr-line-comment').click();
    await dialog.getByTestId('track-pr-suggest').click();
    await dialog.getByTestId('track-pr-composer').fill('Shorter:\n```suggestion\n  return from || HOME;\n```');
    await dialog.getByTestId('track-pr-composer-add').click();
    // Un borrador sin enviar no se aplica: todavía no está en GitHub.
    await expect(dialog.getByTestId('track-pr-draft')).toHaveCount(1);
    await expect(dialog.getByTestId('track-pr-apply')).toHaveCount(0);
    await dialog.getByTestId('track-pr-submit').click();
    await expect(dialog).toHaveCount(0);

    const before = await ok<{ pr: { headSha: string }; comments: Array<{ id: number; body: string }> }>(page.request.get(url));
    const mine = before.comments.find((c) => c.body.includes('```suggestion'))!;
    // El comentario de hubot (sin sugerencia) no tiene botón; el propio sí.
    await page.getByTestId('track-gh-review-open').click();
    const conv = file.locator('[data-testid="track-pr-conv"]', { has: page.getByTestId('track-pr-apply') });
    await expect(conv).toHaveCount(1);
    await expect(file.getByTestId('track-pr-apply')).toHaveCount(1);
    // Esc en la confirmación no aplica nada.
    await conv.getByTestId('track-pr-apply').click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('track-pr-applied')).toHaveCount(0);
    // Confirmar: el hilo queda resuelto con la marca de aplicada y sin el botón.
    await conv.getByTestId('track-pr-apply').click();
    await confirm.getByTestId('confirm-dialog-confirm').click();
    const done = file.locator('[data-testid="track-pr-conv"]', { has: page.getByTestId('track-pr-applied') });
    await expect(done).toHaveAttribute('data-resolved', 'true');
    await expect(file.getByTestId('track-pr-apply')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // La cabeza del PR se movió (hubo un commit en la rama).
    const after = await ok<{ pr: { headSha: string } }>(page.request.get(url));
    expect(after.pr.headSha).not.toBe(before.pr.headSha);

    // API: con la cabeza vieja, 409; un comentario sin sugerencia, 400; uno que no es del PR, 404; cuerpo raro, 400.
    const err = async (data: Record<string, unknown>) => {
      const r = await page.request.patch(url, { data });
      return [r.status(), ((await r.json()) as { error?: string }).error];
    };
    expect(await err({ action: 'apply', commentId: mine.id, sha: before.pr.headSha })).toEqual([409, 'suggestion_head_changed']);
    expect(await err({ action: 'apply', commentId: 2, sha: after.pr.headSha })).toEqual([400, 'suggestion_invalid']);
    expect(await err({ action: 'apply', commentId: 999999, sha: after.pr.headSha })).toEqual([404, 'thread_not_found']);
    expect((await page.request.patch(url, { data: { action: 'apply', commentId: 'x' } })).status()).toBe(400);

    // Otra sugerencia sin aplicar, para ver el botón en los cinco aspectos, claro y oscuro, 1280 y 390.
    await ok(page.request.post(url, { data: { event: 'COMMENT', comments: [{ path: 'src/auth/redirect.ts', line: 7, side: 'RIGHT', body: '```suggestion\n}\n```' }] } }));
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          await page.getByTestId('track-gh-review-open').click();
          const apply = dialog.getByTestId('track-pr-apply');
          await expect(apply, where).toHaveCount(1);
          await apply.scrollIntoViewIfNeeded();
          await expect(apply, where).toBeInViewport({ ratio: 1 });
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          // has: un locator relativo (el de apply arranca en el diálogo y adentro de la figura no lo encuentra).
          const figure = dialog.getByTestId('track-pr-suggestion').filter({ has: page.getByTestId('track-pr-apply') });
          const fBox = await figure.boundingBox();
          const aBox = await apply.boundingBox();
          expect(aBox!.x + aBox!.width, `${where}: el botón se sale de la sugerencia`).toBeLessThanOrEqual(fBox!.x + fBox!.width + 1);
          await page.screenshot({
            animations: 'disabled',
            path: SHOTS ? `${SHOTS}/track-pr-apply-${look}-${theme}-${size.width}.png` : testInfo.outputPath(`apply-${look}-${theme}-${size.width}.png`),
          });
          await page.keyboard.press('Escape');
          await expect(dialog, where).toHaveCount(0);
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('tanda de sugerencias: sumar de dos archivos, un solo commit, hilos resueltos; líneas pisadas no; en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    await connectFleet(page.request, `fake-${uid()}`);
    const { issue, linkId } = await issueWithPr(page.request);
    const url = `/api/track/issues/${issue.id}/github/${linkId}/review`;
    // Tres sugerencias enviadas como review: dos en redirect.ts (la segunda pisa la línea de la primera) y una en el test.
    await ok(
      page.request.post(url, {
        data: {
          event: 'COMMENT',
          comments: [
            { path: 'src/auth/redirect.ts', line: 6, side: 'RIGHT', body: '```suggestion\n  return from || HOME;\n```' },
            { path: 'src/auth/redirect.test.ts', line: 4, side: 'RIGHT', body: "```suggestion\n  expect(nextUrl('/login')).toBe('/home');\n```" },
            { path: 'src/auth/redirect.ts', line: 6, side: 'RIGHT', body: '```suggestion\n  return from;\n```' },
          ],
        },
      }),
    );
    const before = await ok<{ pr: { headSha: string }; comments: Array<{ id: number; path: string; body: string }> }>(page.request.get(url));
    const mine = before.comments.filter((c) => c.body.includes('```suggestion'));
    expect(mine).toHaveLength(3);
    const [a, b, c] = mine;

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('track-gh-review-open').click();
    const dialog = page.getByTestId('track-pr-review');
    const conv = (id: number) => dialog.locator(`[data-testid="track-pr-conv"][data-root="${id}"]`);
    await expect(conv(a.id).getByTestId('track-pr-apply')).toHaveCount(1);
    await expect(dialog.getByTestId('track-pr-batch')).toHaveCount(0);

    // Sumar la primera: aparece la tanda y, como en GitHub, ya no se aplica de a una.
    await conv(a.id).getByTestId('track-pr-batch-add').click();
    await expect(dialog.getByTestId('track-pr-batch-count')).toHaveAttribute('data-count', '1');
    await expect(dialog.getByTestId('track-pr-apply')).toHaveCount(0);
    await expect(conv(a.id).getByTestId('track-pr-batch-remove')).toHaveAttribute('aria-pressed', 'true');
    // La que pisa sus líneas no se puede sumar.
    await expect(conv(c.id).getByTestId('track-pr-batch-add')).toBeDisabled();
    await conv(b.id).getByTestId('track-pr-batch-add').click();
    await expect(dialog.getByTestId('track-pr-batch-count')).toHaveAttribute('data-count', '2');

    // Sacar una y volver a sumarla.
    await conv(b.id).getByTestId('track-pr-batch-remove').click();
    await expect(dialog.getByTestId('track-pr-batch-count')).toHaveAttribute('data-count', '1');
    await conv(b.id).getByTestId('track-pr-batch-add').click();

    // Con la tanda armada, Esc pregunta antes de descartarla; Esc en esa pregunta solo la cierra.
    await page.keyboard.press('Escape');
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await expect(dialog.getByTestId('track-pr-batch-count')).toHaveAttribute('data-count', '2');

    // La barra de la tanda queda a la vista al bajar por el diff.
    await dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.test.ts"]').scrollIntoViewIfNeeded();
    await expect(dialog.getByTestId('track-pr-batch-commit')).toBeInViewport({ ratio: 1 });

    // Aplicar: un solo commit, las dos marcadas como aplicadas y resueltas, la tanda vacía.
    await dialog.getByTestId('track-pr-batch-commit').click();
    await expect(confirm).toBeVisible();
    await confirm.getByTestId('confirm-dialog-confirm').click();
    await expect(conv(a.id)).toHaveAttribute('data-resolved', 'true');
    await expect(conv(b.id)).toHaveAttribute('data-resolved', 'true');
    await expect(dialog.getByTestId('track-pr-applied')).toHaveCount(2);
    await expect(dialog.getByTestId('track-pr-batch')).toHaveCount(0);
    // La que quedó afuera se puede aplicar sola otra vez.
    await expect(conv(c.id).getByTestId('track-pr-apply')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const after = await ok<{ pr: { headSha: string } }>(page.request.get(url));
    expect(after.pr.headSha).not.toBe(before.pr.headSha);

    // API: cabeza vieja 409; líneas pisadas 400; sin sugerencia 400; de otro PR 404; sin ids o sin cabeza, 400.
    const err = async (data: Record<string, unknown>) => {
      const r = await page.request.patch(url, { data });
      return [r.status(), ((await r.json()) as { error?: string }).error];
    };
    expect(await err({ action: 'apply-batch', commentIds: [c.id], sha: before.pr.headSha })).toEqual([409, 'suggestion_head_changed']);
    expect(await err({ action: 'apply-batch', commentIds: [a.id, c.id], sha: after.pr.headSha })).toEqual([400, 'suggestion_overlap']);
    expect(await err({ action: 'apply-batch', commentIds: [2], sha: after.pr.headSha })).toEqual([400, 'suggestion_invalid']);
    expect(await err({ action: 'apply-batch', commentIds: [999999], sha: after.pr.headSha })).toEqual([404, 'thread_not_found']);
    expect((await page.request.patch(url, { data: { action: 'apply-batch', commentIds: [], sha: after.pr.headSha } })).status()).toBe(400);
    expect((await page.request.patch(url, { data: { action: 'apply-batch', commentIds: [c.id] } })).status()).toBe(400);

    // La barra de la tanda en los cinco aspectos, claro y oscuro, 1280 y 390, sin scroll lateral.
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          await page.getByTestId('track-gh-review-open').click();
          await conv(c.id).getByTestId('track-pr-batch-add').click();
          const bar = dialog.getByTestId('track-pr-batch');
          await expect(bar, where).toBeVisible();
          await conv(c.id).scrollIntoViewIfNeeded();
          await expect(dialog.getByTestId('track-pr-batch-commit'), where).toBeInViewport({ ratio: 1 });
          // Al bajar del todo, la tanda queda pegada al borde de arriba del cuerpo: sin franja por donde pase el diff.
          const body = dialog.getByTestId('track-pr-body');
          await body.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
          await expect
            .poll(async () => Math.abs((await bar.boundingBox())!.y - (await body.boundingBox())!.y), { message: `${where}: franja arriba de la tanda` })
            .toBeLessThanOrEqual(1);
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          const bBox = await bar.boundingBox();
          const dBox = await dialog.boundingBox();
          expect(bBox!.x + bBox!.width, `${where}: la tanda se sale del diálogo`).toBeLessThanOrEqual(dBox!.x + dBox!.width + 1);
          await page.screenshot({
            animations: 'disabled',
            path: SHOTS ? `${SHOTS}/track-pr-batch-${look}-${theme}-${size.width}.png` : testInfo.outputPath(`batch-${look}-${theme}-${size.width}.png`),
          });
          await dialog.getByTestId('track-pr-batch-clear').click();
          await page.keyboard.press('Escape');
          await expect(dialog, where).toHaveCount(0);
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('Reviews: los PRs que piden tu review sin issue, revisarlos desde ahí; los que ya son issue no se repiten; accesos', async ({ browser, baseURL }) => {
  const page = await freshPage(browser, baseURL!);
  try {
    // Un team para que My issues muestre la lista (sin teams muestra el vacío de bienvenida).
    await ok(page.request.post('/api/track/projects', { data: { name: `Queue ${uid()}` } }));
    await page.setViewportSize({ width: 1280, height: 860 });
    const section = page.getByTestId('track-review-prs');
    const pr = (ref: string) => section.locator(`[data-testid="track-review-pr"][data-pr="${ref}"]`);

    // Sin GitHub en Fleet: no hay sección (el vacío de arriba lleva a Fleet) y la API dice que no está conectado.
    await page.goto('/en/app/track/my-tasks?tab=reviews', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-my-reviews-connect')).toBeVisible();
    await expect(section).toHaveCount(0);
    expect(await ok(page.request.get('/api/track/reviews'))).toMatchObject({ connected: false, rows: [] });
    expect((await page.request.get('/api/track/reviews/acme/web/42')).status()).toBe(409);

    // Con GitHub: los dos PRs que piden review (el GitHub falso tiene acme/e2e#7 y el borrador acme/web#42).
    await connectFleet(page.request, `fake-${uid()}`);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(section.getByTestId('track-review-pr')).toHaveCount(2);
    await expect(pr('acme/web#42')).toBeVisible();

    // acme/e2e#7 vinculado a un issue con el pedido registrado: sale arriba como issue y no se repite abajo.
    const { issue } = await issueWithPr(page.request);
    await prWebhook(page.request, issue.identifier, 'review_requested', { requested_reviewer: { login: 'octo-fake' } });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(`[data-issue-id="${issue.id}"]`)).toHaveCount(1);
    await expect(section.getByTestId('track-review-pr')).toHaveCount(1);
    await expect(pr('acme/e2e#7')).toHaveCount(0);

    // Abrir el PR sin issue desde el teclado: la misma revisión (diff, reviews); Esc la cierra y el foco vuelve a la fila.
    const open = pr('acme/web#42').getByTestId('track-review-pr-open');
    await open.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByTestId('track-pr-review');
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    await expect(dialog.getByTestId('track-pr-review-item')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    // Aprobar: la review sale a GitHub con tu cuenta y el PR deja la cola (también para la API).
    await open.click();
    await expect(dialog.getByTestId('track-pr-file')).toHaveCount(2);
    await dialog.getByTestId('track-pr-event-APPROVE').check();
    await dialog.getByTestId('track-pr-submit').click();
    await expect(dialog).toHaveCount(0);
    await expect(section).toHaveCount(0);
    const after = await ok<{ rows: Array<{ repo: string; number: number }> }>(page.request.get('/api/track/reviews'));
    expect(after.rows.some((r) => r.repo === 'acme/web' && r.number === 42)).toBe(false);
    const review = await ok<{ reviews: Array<{ state: string; login: string }> }>(page.request.get('/api/track/reviews/acme/web/42'));
    expect(review.reviews.some((r) => r.state === 'approved' && r.login === 'octo-fake')).toBe(true);

    // Rutas: un repo o número con otra forma da 404 y un cuerpo inválido 400 (la sesión la exige la guardia de la ruta:
    // tests/unit/api-route-guards.test.ts; en e2e un contexto sin cookie entra como la persona demo).
    expect((await page.request.get('/api/track/reviews/acme/web/abc')).status()).toBe(404);
    expect((await page.request.get('/api/track/reviews/ac.me/web/1')).status()).toBe(404);
    expect((await page.request.post('/api/track/reviews/acme/web/42', { data: { event: 'NOPE' } })).status()).toBe(400);
  } finally {
    await page.context().close();
  }
});

test('Reviews: la lista de PRs sin issue en los cinco aspectos, claro y oscuro, 1280 y 390, sin scroll lateral', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    await ok(page.request.post('/api/track/projects', { data: { name: `Queue ${uid()}` } }));
    await connectFleet(page.request, `fake-${uid()}`);
    const section = page.getByTestId('track-review-prs');
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto('/en/app/track/my-tasks?tab=reviews', { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          await expect(section.getByTestId('track-review-pr'), where).toHaveCount(2);
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          // Cada fila entra entera en el ancho de la pantalla.
          for (const row of await section.getByTestId('track-review-pr').all()) {
            const box = await row.boundingBox();
            expect(box!.x + box!.width, `${where}: la fila se sale`).toBeLessThanOrEqual(size.width + 1);
          }
          await page.screenshot({
            animations: 'disabled',
            fullPage: true,
            path: SHOTS ? `${SHOTS}/track-review-prs-${look}-${theme}-${size.width}.png` : testInfo.outputPath(`review-prs-${look}-${theme}-${size.width}.png`),
          });
        }
      }
    }
  } finally {
    await page.context().close();
  }
});

test('un PR con más de 100 comentarios, reviews e hilos: se ven todos y el último se resuelve', async ({ browser, baseURL }, testInfo) => {
  const page = await freshPage(browser, baseURL!);
  try {
    // "busy": el GitHub falso le suma 150 hilos (10000…10149, en la línea 4) y 120 reviews, de a 100 por página.
    await connectFleet(page.request, `fake-busy-${uid()}`);
    const { issue } = await issueWithPr(page.request);
    const runs = [
      { theme: 'light', size: { width: 1280, height: 860 } },
      { theme: 'dark', size: { width: 390, height: 844 } },
    ] as const;
    for (const { theme, size } of runs) {
      const where = `${theme} ${size.width}`;
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await page.setViewportSize(size);
      await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
      await page.getByTestId('track-gh-review-open').click();
      const dialog = page.getByTestId('track-pr-review');
      await expect(dialog.getByTestId('track-pr-review-item'), where).toHaveCount(121);
      const row = dialog.locator('[data-testid="track-pr-file"][data-path="src/auth/redirect.ts"] tr[data-line="RIGHT:4"] + tr');
      await expect(row.getByTestId('track-pr-conv'), where).toHaveCount(151);
      const last = row.locator('[data-testid="track-pr-conv"][data-root="10149"]');
      await last.scrollIntoViewIfNeeded();
      if (theme === 'light') {
        // El hilo 151 tiene estado (antes solo los primeros 100) y se puede resolver.
        await expect(last.getByTestId('track-pr-comment'), where).toHaveCount(1);
        await last.getByTestId('track-pr-resolve').click();
      }
      // Al abrir de nuevo sigue resuelto: el estado vino de la segunda página de hilos.
      await expect(last, where).toHaveAttribute('data-resolved', 'true');
      expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: SHOTS ? `${SHOTS}/track-pr-busy-${theme}-${size.width}.png` : testInfo.outputPath(`busy-${theme}-${size.width}.png`) });
      await page.keyboard.press('Escape');
      await expect(dialog, where).toHaveCount(0);
    }
  } finally {
    await page.context().close();
  }
});
