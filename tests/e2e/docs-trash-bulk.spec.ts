import fs from 'fs';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › Papelera: buscar por título y elegir varias páginas para restaurarlas o borrarlas para siempre
 * juntas (Notion solo deja de a una). Borrar para siempre sigue siendo solo para admins: un member
 * elige y restaura, pero no ve el botón de borrar y la API le contesta 403.
 * Workspace propio: "Elegir todas" nunca toca páginas que otros tests dejaron en la papelera.
 */

ownWorkspace('docs-trash-bulk');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-trash-bulk-${name}.png` });
}

async function trashed(request: APIRequestContext, title: string) {
  const res = await request.post('/api/docs/pages', { data: { title } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const { id } = (await res.json()) as { id: string };
  const off = await request.patch(`/api/docs/pages/${id}`, { data: { archived: true } });
  expect(off.ok(), await off.text()).toBeTruthy();
  return id;
}

async function isArchived(request: APIRequestContext, id: string) {
  const res = await request.get(`/api/docs/pages/${id}`);
  if (res.status() === 404) return 'gone';
  return ((await res.json()) as { archived: boolean }).archived ? 'trash' : 'live';
}

async function openTrash(page: Page) {
  await page.goto('/en/app/docs?trash=1', { waitUntil: 'networkidle' });
  const list = page.getByTestId('docs-trash-list');
  await expect(list).toBeVisible();
  return list;
}

const row = (page: Page, title: string) => page.locator('.docs-trash-row', { hasText: title });

test('Docs trash: search, select several, restore them and delete others forever', async ({ page, request }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const tag = uid();
  const ids: Record<string, string> = {};
  for (const name of ['Draft one', 'Draft two', 'Draft three', 'Budget', 'Año viejo', 'Notes']) {
    ids[name] = await trashed(request, `${name} ${tag}`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTrash(page);
  // Only this run's rows: a retry in the same workspace finds the last run's pages too.
  const mine = page.locator('.docs-trash-row', { hasText: tag });
  await expect(mine).toHaveCount(6);
  await shot(page, 'list-light-1280');

  // 1. Search: without case or accents; Esc clears it.
  const search = page.getByTestId('docs-trash-search');
  await search.fill(`ano ${tag}`);
  await expect(page.locator('.docs-trash-row')).toHaveCount(1);
  await expect(row(page, 'Año viejo')).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(mine).toHaveCount(6);

  // 2. "Select all" takes only what the search shows; restore them together.
  await search.fill(`draft ${tag}`);
  await expect(page.locator('.docs-trash-row')).toHaveCount(3);
  await page.getByTestId('docs-trash-select-all').check();
  await expect(page.getByRole('toolbar', { name: '3 selected' })).toBeVisible();
  await shot(page, 'selected-light-1280');
  await page.getByTestId('docs-trash-restore-selected').click();
  for (const name of ['Draft one', 'Draft two', 'Draft three']) {
    await expect.poll(() => isArchived(request, ids[name])).toBe('live');
  }
  await expect(page.locator('.docs-trash-row')).toHaveCount(0);
  await expect(page.getByTestId('docs-trash-restore-selected')).toHaveCount(0);
  for (const name of ['Budget', 'Notes', 'Año viejo']) expect(await isArchived(request, ids[name])).toBe('trash');

  // 3. Two rows by hand, delete forever: the app's dialog, and Cancel keeps them.
  // Below six pages the box stays while it has text, so the filter can still be cleared.
  await expect(search).toBeVisible();
  await search.fill('');
  await expect(mine).toHaveCount(3);
  await row(page, 'Budget').getByRole('checkbox').check();
  await row(page, 'Notes').getByRole('checkbox').check();
  await expect(page.getByTestId('docs-trash-select-all')).toHaveJSProperty('indeterminate', true);
  await page.getByTestId('docs-trash-delete-selected').click();
  const dialog = page.locator('dialog.ui-modal');
  await expect(dialog).toBeVisible();
  await shot(page, 'confirm-light-1280');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await isArchived(request, ids.Budget)).toBe('trash');
  await page.getByTestId('docs-trash-delete-selected').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect.poll(() => isArchived(request, ids.Budget)).toBe('gone');
  await expect.poll(() => isArchived(request, ids.Notes)).toBe('gone');
  await expect(mine).toHaveCount(1);
  expect(await isArchived(request, ids['Año viejo'])).toBe('trash');
});

test('Docs trash: Delete forever on one row asks in the app dialog with the page title, not the browser', async ({ page, request }) => {
  const tag = uid();
  const keep = await trashed(request, `Keep me ${tag}`);
  const gone = await trashed(request, `Remove me ${tag}`);
  // Before: a native confirm() (blocks the page and can't be styled). Any native dialog fails the test.
  const native: string[] = [];
  page.on('dialog', (d) => {
    native.push(d.message());
    void d.dismiss();
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTrash(page);
  // The bulk dialog's <dialog> is always in the page (closed): only the open one counts.
  const dialog = page.locator('dialog.ui-modal[open]');

  await row(page, `Remove me ${tag}`).getByTestId('docs-trash-delete-one').click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(`Remove me ${tag}`);
  await shot(page, 'confirm-one-light-1280');
  // Esc and Cancel keep the page.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await row(page, `Remove me ${tag}`).getByTestId('docs-trash-delete-one').click();
  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(dialog).toBeHidden();
  expect(await isArchived(request, gone)).toBe('trash');

  await row(page, `Remove me ${tag}`).getByTestId('docs-trash-delete-one').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect.poll(() => isArchived(request, gone)).toBe('gone');
  await expect(row(page, `Remove me ${tag}`)).toHaveCount(0);
  await expect(dialog).toBeHidden();
  expect(await isArchived(request, keep)).toBe('trash');
  expect(native).toEqual([]);
});

test('Docs trash at 390 in the five looks, light and dark: no sideways scroll, 40px targets', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const tag = uid();
  for (let i = 0; i < 6; i++) await trashed(request, `A rather long page title that needs room ${i} ${tag}`);
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        await openTrash(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await page.getByTestId('docs-trash-select-all').check();
        await expect(page.getByTestId('docs-trash-delete-selected')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        const targets = page.locator('.docs-trash-check, .docs-trash-tools .btn, .docs-trash-actions .btn');
        for (const t of await targets.all()) {
          const box = await t.boundingBox();
          if (!box) continue;
          expect(box.height, await t.evaluate((el) => el.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(40);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(390);
        }
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});

/** Una persona nueva como member (no admin) del workspace demo. */
async function member(browser: Browser, baseURL: string) {
  const email = `trash-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const db = e2eDb();
  try {
    const sql = async (s: string, args: Array<string | number | null> = []) => (await db.execute({ sql: s, args })).rows as unknown as Array<Record<string, unknown>>;
    const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
    let team = (await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0]?.id as string | undefined;
    if (!team) {
      team = `team-${uid()}`;
      await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', 'demo')", [team]);
    }
    await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
    await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  } finally {
    db.close();
  }
  return ctx;
}

test('Docs trash: a member can select and restore, but gets no Delete forever, and the API says 403', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await member(browser, baseURL);
  try {
    const tag = uid();
    const a = await trashed(ctx.request, `Member page A ${tag}`);
    const b = await trashed(ctx.request, `Member page B ${tag}`);
    const page = await ctx.newPage();
    await openTrash(page);
    await expect(row(page, `Member page A ${tag}`)).toBeVisible();
    await row(page, `Member page A ${tag}`).getByRole('checkbox').check();
    await row(page, `Member page B ${tag}`).getByRole('checkbox').check();
    await expect(page.getByTestId('docs-trash-restore-selected')).toBeVisible();
    await expect(page.getByTestId('docs-trash-delete-selected')).toHaveCount(0);
    await expect(page.locator('.docs-trash-actions').getByRole('button', { name: 'Delete forever' })).toHaveCount(0);
    expect((await ctx.request.delete(`/api/docs/pages/${a}`)).status()).toBe(403);
    expect(await isArchived(ctx.request, a)).toBe('trash');
    await page.getByTestId('docs-trash-restore-selected').click();
    await expect.poll(() => isArchived(ctx.request, a)).toBe('live');
    await expect.poll(() => isArchived(ctx.request, b)).toBe('live');
  } finally {
    await ctx.close();
  }
});
