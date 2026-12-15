import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { setTheme } from './responsive-audit';
import { openLine } from './helpers/lines-numbers';

/**
 * Números de Lines para una member con "Administra Lines" (`lines.admin`) que no es admin del workspace: en la línea
 * de otra persona ve el color, traer grupos y cambiar el nombre (solo el nombre, sin servidor ni credenciales), y no
 * ve el QR, conectar, desconectar, importar, con quién se comparte ni borrar (el servidor responde 403); el aviso
 * dice quién lo hace. En su propia línea tiene todo. El link "se cayó la línea" no le abre el QR de una ajena. En los
 * cinco aspectos, a 1280 y 390, sin scroll de costado. Nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string, opts: { width?: number; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const phone = (opts.width ?? 1280) < 600;
  const ctx = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

/** Una member del workspace demo con "Administra Lines" (sin ser admin del workspace). */
async function linesAdmin(browser: Browser) {
  const email = `lines-admin-${uid()}@la-e2e.io`;
  const demo = await as(browser, 'session-demo');
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await as(browser, email);
  await ctx.request.get('/api/teams/members');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Lea ${uid()}`, team, id]);
  await sql(`INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps, capabilities) VALUES (?, ?, 'member', '*', '["lines.admin"]')`, [team, id]);
  return { ctx, email, id, team };
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** La fila de una línea (su nombre y sus acciones van en el mismo tbody). */
const lineRow = (p: Page, name: string): Locator => p.locator('tbody', { has: p.getByTestId('line-name').filter({ hasText: name }) });

async function ownerOnlyHidden(row: Locator) {
  await openLine(row);
  await expect(row.getByTestId('line-rename-detail')).toBeVisible();
  await expect(row.getByTestId('line-owner-only-note')).toBeVisible();
  for (const id of ['line-connect-btn', 'line-disconnect-btn', 'line-delete-btn', 'line-access-btn', 'line-edit-btn']) await expect(row.getByTestId(id), id).toHaveCount(0);
}

test('Administra Lines: en la línea de otra persona, sin QR, conectar, compartir ni borrar; en la suya, todo', async ({ browser, page }) => {
  test.setTimeout(300_000);
  // La línea del owner (demo), conectada.
  const ownerLine = `Ventas ${uid()}`;
  const created = await page.request.post('/api/groups/numbers', { data: { provider: 'fake', name: ownerLine } });
  expect(created.ok()).toBe(true);
  const { id: ownerLineId } = (await created.json()) as { id: string };
  await page.request.post(`/api/groups/numbers/${ownerLineId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await page.request.get(`/api/groups/numbers/${ownerLineId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');

  const lea = await linesAdmin(browser);
  try {
    // La suya: la agrega ella (nace a su nombre).
    const mine = `Mía ${uid()}`;
    const own = await lea.ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: mine } });
    expect(own.ok()).toBe(true);
    expect(((await own.json()) as { fullControl?: boolean }).fullControl).toBe(true);

    // Lo que dice la API: la ajena sin control completo, la suya con.
    const { numbers: list } = (await (await lea.ctx.request.get('/api/groups/numbers')).json()) as { numbers: Array<{ id: string; name: string; canManage: boolean; fullControl: boolean }> };
    expect(list.find((n) => n.id === ownerLineId)).toMatchObject({ canManage: true, fullControl: false });
    expect(list.find((n) => n.name === mine)).toMatchObject({ canManage: true, fullControl: true });

    const lp = await lea.ctx.newPage();
    await lp.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const theirs = lineRow(lp, ownerLine);
    await ownerOnlyHidden(theirs);
    await expect(theirs.getByTestId('line-sync-btn')).toBeVisible();
    await expect(theirs.getByTestId('line-color-select')).toBeVisible();
    // En la suya, todo.
    const ours = lineRow(lp, mine);
    await openLine(ours);
    await expect(ours.getByTestId('line-connect-btn')).toBeVisible();
    await expect(ours.getByTestId('line-access-btn')).toBeVisible();
    await expect(ours.getByTestId('line-delete-btn')).toBeVisible();
    await expect(ours.getByTestId('line-owner-only-note')).toHaveCount(0);

    // Cambiar el nombre de la ajena en su fila: solo el nombre (sin campos del servidor), y se guarda.
    // Se abre un detalle a la vez: vuelve al de la línea de Lea.
    await openLine(theirs);
    await theirs.getByTestId('line-rename-detail').click();
    // Mientras se escribe, la fila muestra el campo en lugar del nombre: se busca en la página (hay uno solo).
    const input = lp.getByTestId('line-name-input');
    await expect(input).toBeFocused();
    const renamed = `${ownerLine} norte`;
    await input.fill(renamed);
    const saved = lp.waitForResponse((r) => r.url().includes(`/api/groups/numbers/${ownerLineId}`) && r.request().method() === 'PATCH');
    await input.press('Enter');
    const res = await saved;
    expect(res.status()).toBe(200);
    expect(JSON.parse(res.request().postData() ?? '{}')).toEqual({ name: renamed });
    await expect(lineRow(lp, renamed).getByTestId('line-owner-only-note')).toBeVisible();

    // El link "se cayó la línea" de una ajena no le abre el QR.
    await lp.goto(`/en/app/lines/settings?tab=numbers&reconnect=${ownerLineId}`, { waitUntil: 'networkidle' });
    await expect(lineRow(lp, renamed)).toBeVisible();
    await expect(lp.getByRole('dialog')).toHaveCount(0);

    // El owner sigue viendo todo en su línea.
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    await openLine(lineRow(page, renamed));
    await expect(lineRow(page, renamed).getByTestId('line-connect-btn')).toBeVisible();
    await expect(lineRow(page, renamed).getByTestId('line-owner-only-note')).toHaveCount(0);

    // En los cinco aspectos, claro a 1280 y oscuro a 390: lo mismo, sin scroll de costado.
    for (const look of LOOKS) {
      for (const [theme, width] of [['light', 1280], ['dark', 390]] as const) {
        expect((await lea.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        const ctx = await as(browser, lea.email, { width, theme });
        const p = await ctx.newPage();
        await p.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        await ownerOnlyHidden(lineRow(p, renamed));
        for (const b of await lineRow(p, renamed).locator('.gr-number-actions .btn').all()) {
          const box = (await b.boundingBox())!;
          expect(box.height, `${look} ${theme} ${width}`).toBeGreaterThanOrEqual(width < 600 ? 40 : 28);
        }
        expect(await overflow(p), `${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
        await ctx.close();
      }
    }
  } finally {
    await sql('UPDATE users SET ui_look = NULL WHERE id = ?', [lea.id]).catch(() => undefined);
    // Las líneas de la prueba no quedan en el workspace demo.
    await page.request.delete(`/api/groups/numbers/${ownerLineId}`).catch(() => undefined);
    const leaLines = await sql('SELECT id FROM groups_numbers WHERE owner_id = ?', [lea.id]);
    for (const r of leaLines) await page.request.delete(`/api/groups/numbers/${String(r.id)}`).catch(() => undefined);
    await lea.ctx.close();
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [lea.team, lea.id]);
  }
});
