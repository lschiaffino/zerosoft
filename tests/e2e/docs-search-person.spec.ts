import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Docs: el buscador de páginas (⌘P) filtra por persona. En un workspace de dos personas, "By"
 * deja solo las páginas que esa persona creó o editó última. Con una sola persona el filtro no aparece.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-search-person-${name}.png` });
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Docs: la búsqueda filtra por la persona que creó o editó la página', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const baseURL = test.info().project.use.baseURL as string;
  const slow = process.env.CI ? 30_000 : 180_000;
  // Un workspace nuevo con dos personas: la dueña y alguien que invita.
  const owner = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  const member = await browser.newContext({ baseURL });
  try {
    const domain = `${uid()}.docs-person-e2e.test`;
    const ownerEmail = `duena-${uid()}@${domain}`;
    const memberEmail = `invitada-${uid()}@${domain}`;
    await owner.addCookies([{ name: 'zs_e2e_as', value: ownerEmail, url: baseURL }]);
    const onb = await owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: 'Dora Dueña', locale: 'en', apps: ['docs'] } });
    expect(onb.ok(), await onb.text()).toBe(true);

    const tag = `zp${uid()}`;
    const create = async (ctx: typeof owner, title: string) => {
      const res = await ctx.request.post('/api/docs/pages', { data: { title } });
      expect(res.ok(), await res.text()).toBe(true);
      return ((await res.json()) as { id: string }).id;
    };
    const mine = await create(owner, `Plan de Dora ${tag}`);

    // Sola en el workspace: no hay a quién elegir, el filtro no aparece.
    const page = await owner.newPage();
    const dialog = page.getByTestId('docs-switcher');
    const filters = dialog.getByRole('group', { name: 'Search filters' });
    const titles = () => dialog.getByRole('listbox').getByRole('option').locator('.docs-switcher-title');
    /** Abre la página y busca la etiqueta. Una cuenta nueva puede recargar la página una vez: se reintenta. */
    const search = async (count: number) => {
      await page.goto(`/en/app/docs/${mine}`, { waitUntil: 'networkidle' });
      await expect(async () => {
        if (!(await dialog.isVisible())) await page.getByRole('navigation', { name: 'Docs' }).getByRole('button', { name: /^Search/ }).click();
        await dialog.getByRole('combobox', { name: 'Search pages' }).fill(tag);
        await expect(titles()).toHaveCount(count, { timeout: process.env.CI ? 10_000 : 40_000 });
      }).toPass({ timeout: slow });
    };
    await search(1);
    await expect(titles()).toHaveText([`Plan de Dora ${tag}`]);
    await expect(filters.getByLabel('Sort', { exact: true })).toBeVisible();
    await expect(filters.getByLabel('By', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Entra la segunda persona y crea su página en el mismo workspace.
    const invite = await owner.request.post('/api/teams/invites', { data: { emails: [memberEmail], role: 'member' } });
    expect(invite.ok(), await invite.text()).toBe(true);
    const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [memberEmail]))[0]?.token);
    await member.addCookies([{ name: 'zs_e2e_as', value: memberEmail, url: baseURL }]);
    const accepted = await member.request.post('/api/teams/accept', { data: { token } });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Inés Invitada' WHERE email = ?", [memberEmail]);
    const hers = await create(member, `Plan de Inés ${tag}`);
    // La dueña edita el texto de una tercera página que creó Inés: cuenta para las dos.
    const both = await create(member, `Plan compartido ${tag}`);
    const edit = await owner.request.patch(`/api/docs/pages/${both}`, { data: { content: [{ id: 'p', type: 'paragraph', content: 'Lo retocó Dora' }] } });
    expect(edit.ok(), await edit.text()).toBe(true);
    expect(hers).not.toBe(mine);

    // Página nueva: la lista de personas se vuelve a pedir.
    await search(3);
    const by = filters.getByLabel('By', { exact: true });
    await expect(by).toBeVisible({ timeout: slow });
    await expect(by.getByRole('option')).toHaveText(['Anyone', 'Dora Dueña', 'Inés Invitada']);

    await by.selectOption({ label: 'Inés Invitada' });
    await expect.poll(async () => (await titles().allTextContents()).sort(), { timeout: slow }).toEqual([`Plan compartido ${tag}`, `Plan de Inés ${tag}`]);
    await shot(page, 'by');
    await by.selectOption({ label: 'Dora Dueña' });
    await expect.poll(async () => (await titles().allTextContents()).sort(), { timeout: slow }).toEqual([`Plan compartido ${tag}`, `Plan de Dora ${tag}`]);
    // Quitar filtros vuelve a todo, y con el teclado el filtro es una parada más.
    await filters.getByRole('button', { name: 'Clear filters' }).click();
    await expect(titles()).toHaveCount(3);
    await expect(by).toHaveValue('');
    await by.focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Alguien de otro workspace no encuentra nada aunque pida a esa persona por su id.
    const inesId = String((await sql('SELECT id FROM users WHERE email = ?', [memberEmail]))[0]?.id);
    const outsider = await browser.newContext({ baseURL });
    try {
      await outsider.addCookies([{ name: 'zs_e2e_as', value: `afuera-${uid()}@${uid()}.docs-person-e2e.test`, url: baseURL }]);
      const o = await outsider.request.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: 'Afuera', locale: 'en', apps: ['docs'] } });
      expect(o.ok(), await o.text()).toBe(true);
      const res = await outsider.request.get(`/api/docs/search?content=1&q=${tag}&person=${inesId}`);
      expect(res.ok()).toBe(true);
      expect(((await res.json()) as { rows: unknown[] }).rows).toEqual([]);
    } finally {
      await outsider.close();
    }

    // 390 px: el filtro entra sin scroll lateral y mide 40 px de alto para el dedo.
    const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    try {
      await phone.addCookies([{ name: 'zs_e2e_as', value: ownerEmail, url: baseURL }]);
      const m = await phone.newPage();
      await m.goto(`/en/app/docs/${mine}`, { waitUntil: 'domcontentloaded' });
      const md = m.getByTestId('docs-switcher');
      await expect(async () => {
        await m.evaluate(() => window.dispatchEvent(new Event('zs:docs-switcher')));
        await expect(md).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: slow });
      const select = md.getByTestId('docs-switcher-person');
      await expect(select).toBeVisible({ timeout: slow });
      expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const box = await md.getByTestId('docs-switcher-filters').boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await shot(m, '390');
    } finally {
      await phone.close();
    }
  } finally {
    await member.close();
    await owner.close();
  }
});
