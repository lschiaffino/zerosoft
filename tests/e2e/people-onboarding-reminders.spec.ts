import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: recordatorios de tareas de onboarding. HR arranca una checklist para
 * alguien nuevo, ve el aviso de los recordatorios automáticos y manda uno a
 * mano desde la checklist: le llega a quien tiene tareas abiertas, y un
 * segundo el mismo día se rechaza.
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
  const email = `ppl-or-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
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

const notificationsFor = async (userId: string, sourceId: string) =>
  Number((await sql("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people'", [userId, sourceId]))[0].n);

test('HR manda un recordatorio a quien tiene tareas de onboarding abiertas', async ({ page, browser, baseURL, request }) => {
  test.setTimeout(180_000);
  await ok(request.get('/api/people/me'));
  const nora = await member(browser, baseURL!, `Nora Newhire ${uid()}`);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    const { template } = await ok<{ template: { id: string } }>(
      request.post('/api/people/templates', { data: { name: `Remind ${uid()}`, kind: 'onboarding', tasks: [{ title: 'Sign the contract', assignee: 'new_hire', offsetDays: 3 }] } }),
    );
    const { checklist } = await ok<{ checklist: { id: string } }>(request.post('/api/people/checklists', { data: { employeeId: nora.employeeId, templateId: template.id } }));
    const before = await notificationsFor(nora.userId, checklist.id);

    await page.goto(`/en/app/people/${nora.employeeId}?tab=onboarding`, { waitUntil: 'networkidle' });
    const list = page.getByTestId('people-checklist');
    await expect(list).toHaveCount(1);
    const remind = list.getByTestId('people-checklist-remind');
    const first = page.waitForResponse((r) => r.url().endsWith(`/api/people/checklists/${checklist.id}/remind`));
    await remind.click();
    const res = await first;
    expect(res.ok()).toBe(true);
    expect(((await res.json()) as { reminded: number }).reminded).toBe(1);
    await expect(list.getByTestId('people-checklist-reminded')).toBeVisible();
    await expect.poll(() => notificationsFor(nora.userId, checklist.id)).toBe(before + 1);

    // Otro el mismo día: se rechaza con un mensaje y no llega nada más.
    const second = page.waitForResponse((r) => r.url().endsWith(`/api/people/checklists/${checklist.id}/remind`));
    await remind.click();
    expect((await second).status()).toBe(409);
    await expect(list.getByRole('alert')).toBeVisible();
    expect(await notificationsFor(nora.userId, checklist.id)).toBe(before + 1);

    // Nora, sin ser HR, no tiene el botón ni puede mandarlo.
    await nora.page.goto(`/en/app/people/${nora.employeeId}?tab=onboarding`, { waitUntil: 'networkidle' });
    await expect(nora.page.getByTestId('people-checklist')).toHaveCount(1);
    await expect(nora.page.getByTestId('people-checklist-remind')).toHaveCount(0);
    expect((await nora.ctx.request.post(`/api/people/checklists/${checklist.id}/remind`)).status()).toBe(403);

    // La página de Onboarding explica los automáticos y tiene el botón en la checklist.
    await page.goto('/en/app/people/onboarding', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('people-onboarding-auto-remind')).toBeVisible();
    await expect(page.getByTestId('people-checklist').filter({ has: page.locator(`a[href*="${nora.employeeId}"]`) }).getByTestId('people-checklist-remind')).toBeVisible();

    // Con todo hecho, el botón se va.
    const { checklists } = await ok<{ checklists: Array<{ id: string; tasks: Array<{ id: string }> }> }>(request.get(`/api/people/checklists?employeeId=${nora.employeeId}`));
    for (const t of checklists.find((c) => c.id === checklist.id)!.tasks) await ok(request.patch(`/api/people/tasks/${t.id}`, { data: { done: true } }));
    await page.goto(`/en/app/people/${nora.employeeId}?tab=onboarding`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('people-checklist')).toHaveCount(1);
    await expect(page.getByTestId('people-checklist-remind')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await nora.ctx.close();
  }
});
