import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';

/**
 * People: avisos al completar evaluaciones. La persona envía su
 * autoevaluación y su manager recibe el aviso que lo lleva al ciclo; con la
 * del manager enviada, HR se entera de que el ciclo está completo; al cerrar,
 * la persona recibe el aviso de que ya puede leer la evaluación del manager.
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

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una persona más en el workspace demo, con su propia sesión (cookie zs_e2e_as), como en people.spec.ts. */
async function member(browser: Browser, baseURL: string, name: string) {
  const demoTeam = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  const email = `ppl-rn-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  const userId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = ? WHERE id = ?", [name, userId]);
  await sql('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)', [demoTeam, userId, 'member', '*']);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [demoTeam, userId]);
  expect((await ctx.request.post('/api/people/me')).ok()).toBe(true);
  const me = await ok<{ employeeId: string }>(ctx.request.get('/api/people/me'));
  return { ctx, page, userId, employeeId: me.employeeId };
}

/** Los avisos de People de una persona sobre un ciclo (href incluido), del más viejo al más nuevo. */
const notes = async (userId: string, cycleId: string) =>
  (await sql("SELECT href FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people' ORDER BY created_at, rowid", [userId, cycleId])).map((r) => String(r.href));

/** Completa y envía el formulario de evaluación que está en pantalla. */
async function fillAndSubmit(page: Page) {
  const form = page.getByTestId('people-review-form');
  await expect(form).toBeVisible();
  for (const box of await form.getByRole('textbox').all()) await box.fill('Solid quarter');
  for (const sel of await form.getByRole('combobox').all()) await sel.selectOption('4');
  const sent = page.waitForResponse((r) => r.url().includes('/api/people/reviews/') && r.request().method() === 'PATCH');
  await form.locator('button[type="submit"]').click();
  expect((await sent).ok()).toBe(true);
  await expect(page.getByTestId('people-review-form')).toHaveCount(0);
}

test('autoevaluación avisa al manager, la última avisa a HR y el cierre avisa a la persona', async ({ page, browser, baseURL, request }) => {
  test.setTimeout(150_000);
  await ok(request.get('/api/people/me'));
  const boss = await member(browser, baseURL!, `Bruno Boss ${uid()}`);
  const rita = await member(browser, baseURL!, `Rita Report ${uid()}`);
  const errors: string[] = [];
  for (const p of [page, boss.page, rita.page]) p.on('pageerror', (err) => errors.push(err.message));
  try {
    await ok(request.patch(`/api/people/employees/${rita.employeeId}`, { data: { managerId: boss.employeeId } }));
    const { cycle } = await ok<{ cycle: { id: string } }>(request.post('/api/people/cycles', { data: { name: `Notify ${uid()}`, selfReview: true, managerReview: true } }));
    await ok(request.post(`/api/people/cycles/${cycle.id}/launch`, { data: { employeeIds: [rita.employeeId] } }));
    const start = { boss: (await notes(boss.userId, cycle.id)).length, rita: (await notes(rita.userId, cycle.id)).length, hr: (await notes('demo', cycle.id)).length };

    // Rita envía su autoevaluación: a Bruno le llega un aviso que abre el ciclo.
    await rita.page.goto(`/en/app/people/reviews/${cycle.id}`, { waitUntil: 'networkidle' });
    await fillAndSubmit(rita.page);
    await expect.poll(async () => (await notes(boss.userId, cycle.id)).length).toBe(start.boss + 1);
    expect((await notes('demo', cycle.id)).length).toBe(start.hr);

    // Bruno sigue el aviso y escribe la suya: HR se entera de que está todo.
    const href = (await notes(boss.userId, cycle.id)).at(-1)!;
    expect(href).toBe(`/app/people/reviews/${cycle.id}`);
    await boss.page.goto(`/en${href}`, { waitUntil: 'networkidle' });
    await fillAndSubmit(boss.page);
    await expect.poll(async () => (await notes('demo', cycle.id)).length).toBe(start.hr + 1);
    expect((await notes(rita.userId, cycle.id)).length).toBe(start.rita);

    // HR cierra: Rita recibe el aviso y ve la evaluación de su manager.
    await page.goto(`/en/app/people/reviews/${cycle.id}`, { waitUntil: 'networkidle' });
    const closed = page.waitForResponse((r) => r.url().endsWith(`/api/people/cycles/${cycle.id}`) && r.request().method() === 'PATCH');
    await page.getByTestId('people-cycle-close').click();
    expect((await closed).ok()).toBe(true);
    await expect.poll(async () => (await notes(rita.userId, cycle.id)).length).toBe(start.rita + 1);
    await rita.page.goto(`/en${(await notes(rita.userId, cycle.id)).at(-1)!}`, { waitUntil: 'networkidle' });
    await expect(rita.page.getByTestId('people-review')).toHaveCount(2);
    expect(errors).toEqual([]);
  } finally {
    await boss.ctx.close();
    await rita.ctx.close();
  }
});
