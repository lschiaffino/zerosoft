import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: recordatorios de evaluaciones. HR pone el vencimiento de un ciclo
 * abierto, ve el aviso de los recordatorios automáticos y manda uno a mano:
 * le llega a quien tiene su evaluación pendiente, y un segundo el mismo día
 * se rechaza.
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
  const email = `ppl-rr-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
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

const notificationsFor = async (userId: string, cycleId: string) =>
  Number((await sql("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people'", [userId, cycleId]))[0].n);

test('HR pone el vencimiento y manda un recordatorio a quien tiene la evaluación pendiente', async ({ page, browser, baseURL, request }) => {
  test.setTimeout(120_000);
  await ok(request.get('/api/people/me'));
  const rita = await member(browser, baseURL!, `Rita Remind ${uid()}`);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    const { cycle } = await ok<{ cycle: { id: string } }>(request.post('/api/people/cycles', { data: { name: `Remind ${uid()}`, selfReview: true, managerReview: false } }));
    await ok(request.post(`/api/people/cycles/${cycle.id}/launch`, { data: { employeeIds: [rita.employeeId] } }));
    const before = await notificationsFor(rita.userId, cycle.id);

    await page.goto(`/en/app/people/reviews/${cycle.id}`, { waitUntil: 'networkidle' });
    // Sin vencimiento, el aviso pide uno; al ponerlo, dice cuándo salen.
    const hint = page.getByTestId('people-cycle-auto-remind');
    await expect(hint).toBeVisible();
    const hintBefore = await hint.textContent();
    const due = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const dueForm = page.getByTestId('people-cycle-due');
    await dueForm.locator('input[type="date"]').fill(due);
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/people/cycles/${cycle.id}`) && r.request().method() === 'PATCH');
    await dueForm.getByRole('button').click();
    expect((await saved).ok()).toBe(true);
    await expect(hint).not.toHaveText(hintBefore ?? '');
    const { cycles } = await ok<{ cycles: Array<{ id: string; dueDate: string | null }> }>(request.get('/api/people/cycles'));
    expect(cycles.find((c) => c.id === cycle.id)?.dueDate).toBe(due);

    // A mano: le llega a Rita.
    const remind = page.getByTestId('people-cycle-remind');
    const first = page.waitForResponse((r) => r.url().endsWith('/remind'));
    await remind.click();
    const res = await first;
    expect(res.ok()).toBe(true);
    expect(((await res.json()) as { reminded: number }).reminded).toBe(1);
    await expect(page.getByRole('status')).not.toBeEmpty();
    await expect.poll(() => notificationsFor(rita.userId, cycle.id)).toBe(before + 1);

    // Otro el mismo día: se rechaza y no llega nada más.
    const second = page.waitForResponse((r) => r.url().endsWith('/remind'));
    await remind.click();
    expect((await second).status()).toBe(409);
    expect(await notificationsFor(rita.userId, cycle.id)).toBe(before + 1);

    // Rita, sin ser HR, no puede mandarlo.
    expect((await rita.ctx.request.post(`/api/people/cycles/${cycle.id}/remind`)).status()).toBe(403);

    // Con todo enviado, el botón y el aviso se van.
    const { reviews } = await ok<{ reviews: Array<{ id: string; questions: Array<{ id: string; kind: string }> }> }>(rita.ctx.request.get(`/api/people/reviews?cycleId=${cycle.id}`));
    const own = reviews[0];
    await ok(rita.ctx.request.patch(`/api/people/reviews/${own.id}`, { data: { answers: Object.fromEntries(own.questions.map((q) => [q.id, q.kind === 'rating' ? 4 : 'ok'])), submit: true } }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('people-cycle-remind')).toHaveCount(0);
    await expect(page.getByTestId('people-cycle-auto-remind')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await rita.ctx.close();
  }
});
