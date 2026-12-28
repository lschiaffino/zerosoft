import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Inbox, snippets del equipo (lib/inbox/core.ts, components/inbox/InboxSettings.tsx): la dueña de un workspace crea un
 * snippet en Ajustes y lo comparte con el equipo; una persona del workspace lo ve en "De tu equipo" (sin editar ni
 * borrar) y le llega con los suyos para usar con ;. Dejar de compartirlo lo saca. Después, la sección en los cinco
 * aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado. Personas y textos inventados; por testid e ids.
 */

test.describe.configure({ timeout: 300_000, mode: 'serial' });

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

async function context(browser: Browser, email: string, width = 1280, theme?: 'light' | 'dark'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }, ...(theme ? [{ name: 'zs_theme', value: theme, url: baseURL }] : [])]);
  return ctx;
}

let ownerEmail = '';
let mateEmail = '';

/** La dueña con su workspace de equipo y una persona miembro con ese workspace activo. */
async function setupTeam(browser: Browser) {
  if (mateEmail) return;
  ownerEmail = `snip-owner-${uid()}@${uid()}.mail-e2e.test`;
  const own = await context(browser, ownerEmail);
  const onb = await own.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Olga Owner', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await own.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await own.close();
  const ownerId = String((await sql('SELECT id FROM users WHERE email = ?', [ownerEmail]))[0].id);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [ownerId]))[0].id);

  mateEmail = `snip-mate-${uid()}@${uid()}.mail-e2e.test`;
  const mate = await context(browser, mateEmail);
  const first = await mate.newPage();
  await first.goto('/en/app', { waitUntil: 'networkidle' });
  const mateId = String((await sql('SELECT id FROM users WHERE email = ?', [mateEmail]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Bruno Mate' WHERE id = ?", [mateId]);
  await sql("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'member')", [team, mateId]);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team, mateId]);
  await mate.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await mate.close();
}

async function snippetsSection(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="inbox-snippets"]');
  await expect(section).toBeVisible({ timeout: 60_000 });
  return section;
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('a shared snippet reaches the team, read only, and unsharing takes it away', async ({ browser }) => {
  await setupTeam(browser);
  const title = `Prices ${uid()}`;
  const owner = await context(browser, ownerEmail);
  const page = await owner.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  // La dueña lo crea compartido.
  const section = await snippetsSection(page);
  await section.getByTestId('inbox-snippet-new').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#ib-sn-title')).toBeVisible();
  await dialog.locator('#ib-sn-title').fill(title);
  await dialog.locator('#ib-sn-key').fill(`p${uid()}`);
  await dialog.locator('#ib-sn-body').fill('Hi {first_name}, the price list is attached.');
  await expect(dialog.getByTestId('inbox-snippet-shared')).not.toBeChecked();
  await dialog.getByTestId('inbox-snippet-shared').check();
  await dialog.getByTestId('inbox-snippet-save').click();
  await expect(dialog).toBeHidden();
  const mineRow = section.getByTestId('inbox-snippets-mine').getByTestId('inbox-snippet-row').filter({ hasText: title });
  await expect(mineRow).toHaveAttribute('data-shared', '1');

  // La persona del equipo lo ve en "De tu equipo", sin editar ni borrar, y le llega para usar.
  const mate = await context(browser, mateEmail);
  const matePage = await mate.newPage();
  matePage.on('pageerror', (err) => errors.push(err.message));
  let mateSection = await snippetsSection(matePage);
  const teamList = mateSection.getByTestId('inbox-snippets-team');
  const teamRow = teamList.getByTestId('inbox-snippet-row').filter({ hasText: title });
  await expect(teamRow).toBeVisible();
  await expect(teamRow.getByRole('button')).toHaveCount(0);
  const api = (await (await mate.request.get('/api/inbox/snippets')).json()) as { snippets: Array<{ title: string; mine: boolean; shared: boolean }> };
  expect(api.snippets.find((s) => s.title === title)).toMatchObject({ mine: false, shared: true });

  // La dueña deja de compartirlo: al equipo ya no le llega.
  await mineRow.getByTestId('inbox-snippet-edit').click();
  await expect(dialog.getByTestId('inbox-snippet-shared')).toBeChecked();
  await dialog.getByTestId('inbox-snippet-shared').uncheck();
  await dialog.getByTestId('inbox-snippet-save').click();
  await expect(dialog).toBeHidden();
  await expect(mineRow).toHaveAttribute('data-shared', '0');
  mateSection = await snippetsSection(matePage);
  await expect(mateSection.getByTestId('inbox-snippets-team')).toHaveCount(0);

  // Y lo vuelve a compartir para la pasada de aspectos.
  await mineRow.getByTestId('inbox-snippet-edit').click();
  await dialog.getByTestId('inbox-snippet-shared').check();
  await dialog.getByTestId('inbox-snippet-save').click();
  await expect(mineRow).toHaveAttribute('data-shared', '1');
  expect(errors).toEqual([]);
  await owner.close();
  await mate.close();
});

test('team snippets in the five looks, light and dark, at 1280 and 390', async ({ browser }) => {
  await setupTeam(browser);
  // Uno compartido propio de esta prueba (no depende de la anterior).
  const owner = await context(browser, ownerEmail);
  const made = await owner.request.post('/api/inbox/snippets', { data: { title: `Hours ${uid()}`, body: 'We open at nine and close at six, Monday to Friday.', shortcut: `h${uid()}`, shared: true } });
  expect(made.ok(), await made.text()).toBe(true);
  await owner.close();
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        const ctx = await context(browser, mateEmail, width, theme);
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        const page = await ctx.newPage();
        const section = await snippetsSection(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const row = section.getByTestId('inbox-snippets-team').getByTestId('inbox-snippet-row').first();
        await expect(row).toBeVisible();
        const box = (await row.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        await ctx.close();
      });
    }
  }
});
