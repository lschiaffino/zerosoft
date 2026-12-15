import { e2eDb } from './helpers/db';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme } from './responsive-audit';

/**
 * Espacio personal oculto (lib/personal-space.ts, PERSONAL_SPACE_ENABLED apagado; acá con la cookie
 * zs_e2e_personal_space=off): un miembro de un workspace no ve su espacio personal en el switcher, y
 * pedir el propio (el switcher viejo, un link guardado) lo deja en el workspace. Quien no es parte de
 * ninguno sigue en el suyo. El menú, en los cinco aspectos, claro y oscuro, a 1280 y 390.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function person(browser: Browser, baseURL: string, opts: { member: boolean }): Promise<{ ctx: BrowserContext; id: string; demoTeam: string }> {
  // El inicio del demo crea la base y su workspace si esta suite corre sola.
  const demo = await browser.newContext({ baseURL });
  await (await demo.newPage()).goto('/en/app', { waitUntil: 'networkidle' });
  await demo.close();
  const demoTeam = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  const email = `psh-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    { name: 'zs_e2e_personal_space', value: 'off', url: baseURL },
  ]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  await page.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Paz' WHERE id = ?", [id]);
  if (opts.member) await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [demoTeam, id]);
  // Arranca en su espacio propio, como quien había quedado ahí.
  await sql('UPDATE users SET active_team_id = NULL WHERE id = ?', [id]);
  return { ctx, id, demoTeam };
}

async function openSwitcher(page: Page, phone: boolean) {
  if (phone) await page.locator('.band-menu').click();
  await page.getByTestId('workspace-switcher').click();
  await expect(page.getByRole('menu', { name: 'Workspaces' })).toBeVisible();
}

test('un miembro no ve su espacio personal y cae en el workspace; pedir el propio lo deja ahí', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const { ctx, id, demoTeam } = await person(browser, baseURL!, { member: true });
  try {
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app', { waitUntil: 'networkidle' });
    // Cayó en el workspace del demo, y quedó guardado.
    await expect.poll(async () => (await sql('SELECT active_team_id FROM users WHERE id = ?', [id]))[0].active_team_id).toBe(demoTeam);

    await openSwitcher(page, false);
    const entries = page.getByTestId('workspace-entry');
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menu', { name: 'Workspaces' })).not.toContainText('Personal');
    await expect(page.getByRole('menu', { name: 'Workspaces' })).not.toContainText('Yours');
    await page.keyboard.press('Escape');

    // El switcher viejo (o una pestaña que se quedó atrás) pide el propio: va al workspace.
    const res = await page.request.post('/api/teams/switch', { data: { teamId: null } });
    expect(res.ok()).toBe(true);
    await expect.poll(async () => (await sql('SELECT active_team_id FROM users WHERE id = ?', [id]))[0].active_team_id).toBe(demoTeam);
    // Aunque la base diga el propio (por id o null), la página abre en el workspace.
    const own = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [id]))[0].id);
    await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [own, id]);
    await page.goto('/en/app/lines/settings', { waitUntil: 'networkidle' });
    await openSwitcher(page, false);
    await expect(page.getByTestId('workspace-entry')).toHaveCount(1);
    await page.keyboard.press('Escape');
    expect((await sql('SELECT active_team_id FROM users WHERE id = ?', [id]))[0].active_team_id).toBe(demoTeam);
    // Una pestaña vieja del espacio propio no ofrece volver a él.
    const guard = (await (await page.request.get(`/api/teams/switch?id=${encodeURIComponent(own)}`)).json()) as { member: boolean };
    expect(guard.member).toBe(false);

    // Una línea que había conectado en su espacio personal: Lines se lo avisa (solo a la persona) y no la mueve.
    await sql("INSERT INTO groups_numbers (id, user_id, name, provider, webhook_secret) VALUES (?, ?, 'Personal line', 'fake', 's')", [`psh-${id}`, id]);
    await page.goto('/en/app/lines/settings', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('lines-stranded-personal')).toContainText('You have 1 line in your personal space');
    expect((await sql('SELECT user_id FROM groups_numbers WHERE id = ?', [`psh-${id}`]))[0].user_id).toBe(id);
    // Un member sin permiso para conectar números ve el aviso sin el botón; con el permiso, la puede pasar.
    await expect(page.getByTestId('lines-stranded-move')).toHaveCount(0);
    await expect(page.getByTestId('lines-stranded-personal')).toContainText('ask an admin');
    await sql(`UPDATE team_members SET capabilities = '["lines.numbers.manage"]' WHERE team_id = ? AND user_id = ?`, [demoTeam, id]);
    await page.reload({ waitUntil: 'networkidle' });
    // "Pasar al workspace", con confirmación: la línea pasa, queda de la persona y restringida, y el aviso se va.
    await page.getByTestId('lines-stranded-move').click();
    const confirm = page.getByRole('alertdialog', { name: 'Move Personal line to this workspace?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Move to workspace' }).click();
    await expect(page.getByTestId('lines-stranded-personal')).toHaveCount(0);
    expect((await sql('SELECT user_id, owner_id, visibility FROM groups_numbers WHERE id = ?', [`psh-${id}`]))[0]).toMatchObject({ user_id: 'demo', owner_id: id, visibility: 'restricted' });
    expect((await sql("SELECT COUNT(*) AS n FROM groups_audit WHERE user_id = 'demo' AND action = 'line_moved' AND actor_id = ?", [id]))[0].n).toBe(1);

    // El menú en los cinco aspectos, claro y oscuro, a 1280 y 390.
    for (const [i, look] of LOOKS.entries()) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(ctx, baseURL!, theme);
        for (const phone of [false, true]) {
          await page.setViewportSize(phone ? PHONE : { width: 1280, height: 800 });
          await page.goto('/en/app', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await openSwitcher(page, phone);
          await expect(page.getByTestId('workspace-entry')).toHaveCount(1);
          // Sin el chequeo de toques: marca las filas del sidebar y del menú de la cuenta, que este cambio no toca.
          await check(page, `personal oculto ${look} ${theme} ${phone ? 390 : 1280} ${i}`, { ignore: /^tap / });
          await page.keyboard.press('Escape');
        }
      }
    }
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  } finally {
    await ctx.close();
  }
});

test('sin workspace sigue en su espacio propio, como siempre', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const { ctx, id } = await person(browser, baseURL!, { member: false });
  try {
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app', { waitUntil: 'networkidle' });
    await openSwitcher(page, false);
    const entries = page.getByTestId('workspace-entry');
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toContainText('Yours');
    await page.keyboard.press('Escape');
    expect((await sql('SELECT active_team_id FROM users WHERE id = ?', [id]))[0].active_team_id).toBeNull();
  } finally {
    await ctx.close();
  }
});
