import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Lines › Ajustes › Números: el dueño se lee como un control (con borde), un admin asigna dueño de una vez a las
 * líneas sin dueño (escribe solo al tocar el botón), arriba de la tabla se dice qué líneas ve quien mira, y el
 * dueño elegido sigue ahí después de recargar. Corre en un workspace propio (no el demo, que comparten otros
 * tests en paralelo). Proveedor falso (GROUPS_FAKE=1), nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function as(browser: Browser, email: string, colorScheme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, colorScheme });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Crea la cuenta (el primer pedido la da de alta) y devuelve su id. */
async function account(browser: Browser, email: string, name: string) {
  const ctx = await as(browser, email);
  const first = await ctx.request.get('/api/teams/members');
  expect(first.status(), await first.text()).toBeLessThan(500);
  await ctx.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now') WHERE id = ?", [name, id]);
  return id;
}

/** Un workspace de equipo propio: su dueña (admin) y, si se pide, un member. */
async function workspace(browser: Browser, tag: string) {
  const bossEmail = `scope-boss-${tag}@lines-e2e.io`;
  const boss = await account(browser, bossEmail, `Bruna Jefa ${tag}`);
  const wsName = `Equipo ${tag}`;
  let team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [boss]))[0]?.id as string | undefined;
  if (!team) {
    team = `scope-team-${tag}`;
    await sql("INSERT INTO teams (id, name, owner_id, use_mode) VALUES (?, ?, ?, 'team')", [team, wsName, boss]);
    await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'owner', '*')", [team, boss]);
  }
  // Empieza como espacio personal: un solo integrante.
  await sql("UPDATE teams SET name = ?, use_mode = 'personal' WHERE owner_id = ?", [wsName, boss]);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team, boss]);
  return { boss, bossEmail, team: String(team), wsName };
}

async function addMember(browser: Browser, team: string, tag: string) {
  const email = `scope-member-${tag}@lines-e2e.io`;
  const name = `Bea Miembro ${tag}`;
  const id = await account(browser, email, name);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team, id]);
  return { id, email, name };
}

async function openMenu(trigger: Locator, menu: Locator) {
  await trigger.scrollIntoViewIfNeeded();
  await expect(async () => {
    if (!(await menu.isVisible())) await trigger.click();
    await expect(menu).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (p: Page, name: string) => {
  const dir = process.env.LINES_SHOTS_DIR;
  if (dir) await p.screenshot({ path: `${dir}/${name}.png`, fullPage: false, animations: 'disabled' });
};
const NUMBERS = '/en/app/lines/settings?tab=numbers';

test('Números: alcance, dueño con borde, asignar dueño a las líneas sin dueño y que quede después de recargar', async ({ browser }) => {
  test.setTimeout(240_000);
  const tag = uid();
  const ws = await workspace(browser, tag);
  const bossCtx = await as(browser, ws.bossEmail);
  const page = await bossCtx.newPage();
  try {
    const ids: string[] = [];
    for (const n of ['Ventas', 'Soporte', 'Cobranzas']) {
      const res = await bossCtx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `${n} ${tag}` } });
      expect(res.status(), await res.text()).toBe(201);
      ids.push(((await res.json()) as { id: string }).id);
    }
    // Una línea nueva queda a nombre de quien la agrega, también si es admin, y sigue abierta a todos.
    expect((await sql("SELECT COUNT(*) AS c FROM groups_numbers WHERE id IN (?, ?, ?) AND owner_id = ? AND visibility = 'all'", [...ids, ws.boss]))[0].c).toBe(3);
    // Las líneas de antes de ese cambio no tienen dueño: se arma ese caso para la asignación en bloque.
    await sql('UPDATE groups_numbers SET owner_id = NULL WHERE id IN (?, ?, ?)', ids);

    // Espacio personal: lo dice, y no hay asignación en bloque (no hay a quién).
    await page.goto(NUMBERS, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('lines-scope')).toHaveAttribute('data-scope', 'personal');
    await expect(page.getByTestId('lines-scope')).toContainText('personal space');
    await expect(page.getByTestId('lines-bulk-owner')).toHaveCount(0);

    // Workspace de equipo con una member: la admin ve todas las líneas y lo dice con el nombre del workspace.
    await sql("UPDATE teams SET use_mode = 'team' WHERE owner_id = ?", [ws.boss]);
    const bea = await addMember(browser, ws.team, tag);
    await page.reload({ waitUntil: 'networkidle' });
    const scope = page.getByTestId('lines-scope');
    await expect(scope).toHaveAttribute('data-scope', 'admin');
    await expect(scope).toHaveText(`You see every line in ${ws.wsName}, as an admin.`);

    // El dueño se ve como un control: con borde visible, también en "No owner".
    const firstRow = page.locator(`[data-number-id="${ids[0]}"]`);
    const picker = firstRow.getByTestId('line-owner');
    await expect(picker).toHaveAccessibleName(new RegExp(`^Owner of Ventas ${tag}( · Not connected| ···\\d{4})?: No owner$`));
    const border = await picker.evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(border).not.toBe('rgba(0, 0, 0, 0)');
    expect(border).not.toBe('transparent');

    // Asignar en bloque: cuenta las líneas sin dueño y no escribe hasta tocar el botón.
    const bulk = page.getByTestId('lines-bulk-owner');
    await expect(bulk).toContainText('3 lines have no owner.');
    const apply = bulk.getByTestId('lines-bulk-owner-apply');
    await expect(apply).toBeDisabled();
    await shot(page, 'owner-scope-admin-1280-light');
    const panel = page.getByTestId('lines-bulk-owner-pick-panel');
    await openMenu(bulk.getByTestId('lines-bulk-owner-pick'), panel);
    await panel.getByRole('option', { name: new RegExp(bea.name) }).click();
    await expect(panel).toHaveCount(0);
    // Elegir a la persona no guardó nada.
    expect((await sql('SELECT COUNT(*) AS c FROM groups_numbers WHERE id IN (?, ?, ?) AND owner_id IS NOT NULL', ids))[0].c).toBe(0);
    await expect(apply).toHaveText('Assign owner to 3 lines');
    await apply.click();
    // Tres pedidos y la recarga de la lista: en next dev la primera vez compila las rutas.
    await expect(page.getByText(`${bea.name} now owns 3 lines`)).toBeVisible({ timeout: 90_000 });
    await expect(bulk).toHaveCount(0);
    for (const id of ids) await expect(page.locator(`[data-number-id="${id}"]`).getByTestId('line-owner')).toContainText(bea.name);

    // Después de recargar, el dueño sigue: en la pantalla y en la base.
    await page.reload({ waitUntil: 'networkidle' });
    for (const id of ids) await expect(page.locator(`[data-number-id="${id}"]`).getByTestId('line-owner')).toContainText(bea.name);
    expect((await sql('SELECT COUNT(*) AS c FROM groups_numbers WHERE id IN (?, ?, ?) AND owner_id = ?', [...ids, bea.id]))[0].c).toBe(3);

    // Uno por fila: pasa una línea a la admin, recarga y sigue.
    const rowPanel = page.getByTestId('line-owner-panel');
    await openMenu(picker, rowPanel);
    await rowPanel.getByRole('combobox').fill('Jefa');
    const saved = page.waitForResponse((r) => r.url().includes(`/api/groups/numbers/${ids[0]}`) && r.request().method() === 'PATCH');
    await page.keyboard.press('Enter');
    expect((await saved).status()).toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(picker).toHaveAccessibleName(new RegExp(`^Owner of Ventas ${tag}( · Not connected| ···\\d{4})?: Bruna Jefa ${tag}$`));
    // Una sin dueño vuelve a mostrar la asignación en bloque, con la cuenta justa.
    await bossCtx.request.patch(`/api/groups/numbers/${ids[1]}`, { data: { ownerId: null } });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('lines-bulk-owner')).toContainText('1 line has no owner.');

    // Claro y oscuro, a 1280 y 390: sin scroll lateral y el bloque entra en pantalla.
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.getByTestId('lines-scope')).toBeVisible();
        expect(await overflow(page)).toBeLessThanOrEqual(0);
        if (width === 1280) {
          // El selector con borde no empuja columnas fuera de la caja: la tabla entra sin scroll de costado.
          const wrapBox = (await page.getByTestId('numbers-table-wrap').boundingBox())!;
          const tableBox = (await page.getByTestId('numbers-table').boundingBox())!;
          expect(tableBox.x + tableBox.width).toBeLessThanOrEqual(wrapBox.x + wrapBox.width);
        }
        const box = (await page.getByTestId('lines-bulk-owner').boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await shot(page, `owner-scope-admin-${width}-${scheme}`);
      }
    }

    // La member: lo suyo, lo abierto y lo compartido; sin asignación en bloque ni selector de dueño.
    const beaCtx = await as(browser, bea.email);
    try {
      const mp = await beaCtx.newPage();
      await mp.goto(NUMBERS, { waitUntil: 'networkidle' });
      await expect(mp.getByTestId('lines-scope')).toHaveAttribute('data-scope', 'member');
      await expect(mp.getByTestId('lines-scope')).toHaveText(`You see the lines open to everyone in ${ws.wsName}, the ones you own and the ones shared with you.`);
      await expect(mp.getByTestId('lines-bulk-owner')).toHaveCount(0);
      await expect(mp.getByTestId('line-owner')).toHaveCount(0);
      await shot(mp, 'owner-scope-member-1280-light');
    } finally {
      await beaCtx.close();
    }
  } finally {
    await bossCtx.close();
  }
});
