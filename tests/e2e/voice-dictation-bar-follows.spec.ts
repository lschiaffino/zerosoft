import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * El botón de dictar (components/voice/DictationHost.tsx, .vc-bar) sigue al campo cuando la página cambia sin que el
 * campo cambie de tamaño. En Inbox › pestaña Equipo, comentar con el campo enfocado agrega el comentario arriba y corre
 * el campo hacia abajo: el botón se quedaba flotando sobre el comentario nuevo (tapando su ×). Y el menú de
 * @menciones, que se abre arriba del campo, ocupaba la esquina donde estaba el botón: quedaba encima de la lista. Ahora
 * el botón va dentro del campo (como en el campo de un chat) y se vuelve a ubicar cuando la página cambia.
 * Cuenta propia con un compañero y el Gmail de prueba; datos inventados. 1280 y 390.
 */

test.describe.configure({ timeout: 300_000 });
test.slow(process.env.E2E_DEV === '1');

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function context(browser: Browser, email: string, width: number): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Dueña con Gmail de prueba sincronizado, un compañero en su workspace y el hilo compartido con él. */
async function setup(browser: Browser, width: number) {
  const email = `vbar-owner-${uid()}@${uid()}.mail-e2e.test`;
  const ctx = await context(browser, email, width);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Olga Owner', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  expect((await ctx.request.patch('/api/voice/settings', { data: { showBar: true } })).ok()).toBe(true);
  const page = await ctx.newPage();
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-gmail-card');
  await card.getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(card.getByRole('button', { name: 'Sync now' }).first()).toBeVisible({ timeout: 90_000 });
  await card.getByRole('button', { name: 'Sync now' }).first().click();
  await expect
    .poll(async () => Number((await sql("SELECT COUNT(*) AS n FROM inbox_threads t JOIN users u ON u.id = t.owner_id WHERE u.email = ? AND t.channel = 'gmail'", [email]))[0].n), { timeout: 90_000 })
    .toBeGreaterThan(0);
  const ownerId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [ownerId]))[0].id);
  const thread = String((await sql("SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'gmail' ORDER BY last_message_at DESC, id LIMIT 1", [ownerId]))[0].id);

  const mateEmail = `vbar-mate-${uid()}@${uid()}.mail-e2e.test`;
  const mctx = await context(browser, mateEmail, width);
  const first = await mctx.newPage();
  await first.goto('/en/app', { waitUntil: 'networkidle' });
  await mctx.close();
  const mate = String((await sql('SELECT id FROM users WHERE email = ?', [mateEmail]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Bruno Mate', active_team_id = ? WHERE id = ?", [team, mate]);
  await sql("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'member')", [team, mate]);
  const shared = await ctx.request.post('/api/inbox/team', { data: { op: 'share', thread, userIds: [mate] } });
  expect(shared.ok(), await shared.text()).toBe(true);
  return { ctx, page, thread };
}

async function openTeamTab(page: Page, threadId: string) {
  await page.goto(`/en/app/inbox?t=${encodeURIComponent(threadId)}`, { waitUntil: 'networkidle' });
  const team = page.getByTestId('email-person-panel').getByTestId('inbox-team');
  // Hasta que la página hidrata, el botón todavía no hace nada: se reintenta.
  await expect(async () => {
    if (!(await team.isVisible())) await page.getByTestId('inbox-team-open').click({ timeout: 3_000 });
    await expect(team).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 120_000 });
  return team;
}

/** El botón respecto del campo enfocado y de lo que no tiene que tapar (comentarios, menú de menciones). */
const measure = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.vc-bar')?.getBoundingClientRect();
    const field = document.querySelector('[data-testid="inbox-team-input"]')!.getBoundingClientRect();
    if (!bar) return { shown: false, inside: false, covers: 0 };
    const hit = (r: DOMRect) => r.width > 0 && !(r.right <= bar.left || r.left >= bar.right || r.bottom <= bar.top || r.top >= bar.bottom);
    const covers = [...document.querySelectorAll('[data-testid="inbox-team-comment"], [data-testid="inbox-team-suggest"]')].filter((el) => hit(el.getBoundingClientRect())).length;
    // Dentro del campo, en su esquina de abajo a la derecha (como en el campo de un chat).
    const inside = bar.left >= field.left && bar.right <= field.right && bar.top >= field.top && bar.bottom <= field.bottom;
    return { shown: true, inside, covers };
  });

for (const width of [1280, 390]) {
  test(`el botón de dictar sigue al campo de comentarios del equipo y no tapa el comentario nuevo ni las menciones (${width})`, async ({ browser }) => {
    const s = await setup(browser, width);
    const errors: string[] = [];
    s.page.on('pageerror', (e) => errors.push(e.message));
    try {
      const team = await openTeamTab(s.page, s.thread);
      const input = team.getByTestId('inbox-team-input');
      await input.click();
      await expect(input).toBeFocused();
      await expect(s.page.locator('.vc-bar')).toBeVisible();
      await expect.poll(() => measure(s.page)).toMatchObject({ shown: true, inside: true, covers: 0 });

      // Dos comentarios con el campo enfocado: cada uno corre el campo hacia abajo sin cambiarle el tamaño.
      for (const [n, body] of [
        [1, 'Can you check the dates?'],
        [2, 'And the attached quote, please.'],
      ] as const) {
        await input.fill(body);
        await s.page.keyboard.press('ControlOrMeta+Enter');
        await expect(team.getByTestId('inbox-team-comment')).toHaveCount(n);
        await expect(input).toHaveValue('');
        await expect(input).toBeFocused();
        await expect.poll(() => measure(s.page)).toMatchObject({ shown: true, inside: true, covers: 0 });
      }

      // El menú de @menciones, que se abre junto al campo: el botón no queda encima de la lista.
      await input.pressSequentially('@');
      await expect(team.getByTestId('inbox-team-suggest')).toBeVisible();
      await expect.poll(() => measure(s.page)).toMatchObject({ shown: true, inside: true, covers: 0 });
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await s.ctx.close();
    }
  });
}
