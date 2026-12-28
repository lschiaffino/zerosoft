import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';

/**
 * Sub-teams que heredan los estados de project (como Linear): en los ajustes
 * del team se elige el team padre; en Ajustes › Estados de project el
 * sub-team muestra que hereda del padre y puede pasar a tener los suyos; un
 * project que lidera el sub-team usa los estados del padre. Por rol, testid y
 * lo que devuelve la API. Borra lo que crea.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

type Status = { id: string; project_id: string | null; name: string; category: string };
const statuses = async (request: APIRequestContext) => (await ok<{ rows: Status[]; parents: Record<string, string> }>(request.get('/api/track/plan-statuses')));

test('Sub-teams: elegir el team padre, heredar sus estados de project y pasar a propios', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const eng = await ok<{ id: string; name: string }>(request.post('/api/track/projects', { data: { name: `ST eng ${uid()}` } }));
  const web = await ok<{ id: string; name: string }>(request.post('/api/track/projects', { data: { name: `ST web ${uid()}` } }));
  let planId = '';
  try {
    // Eng con estados propios y uno suyo, "Review".
    await ok(request.post('/api/track/plan-statuses', { data: { teamMode: 'own', teamId: eng.id } }));
    const review = await ok<Status>(request.post('/api/track/plan-statuses', { data: { category: 'in_progress', name: `Review ${uid()}`, teamId: eng.id } }));

    // 1) Ajustes del team Web › General: el padre es Eng.
    await page.goto(`/en/app/track/team/${web.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('track-project-settings').click();
    const drawer = page.getByTestId('track-project-drawer');
    await expect(drawer.getByTestId('track-team-general')).toBeVisible();
    const parent = drawer.getByTestId('track-team-parent');
    await expect(parent.locator(`option[value="${eng.id}"]`)).toHaveCount(1);
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/track/projects/${web.id}`) && r.request().method() === 'PATCH');
    await parent.selectOption(eng.id);
    expect((await saved).status()).toBe(200);
    await expect(parent).toHaveValue(eng.id);
    expect((await statuses(request)).parents[web.id]).toBe(eng.id);
    await page.keyboard.press('Escape');

    // 2) Un project que lidera Web puede usar el estado de Eng.
    const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `ST plan ${uid()}`, leadTeamId: web.id, statusId: review.id } }));
    planId = plan.id;
    const got = await ok<{ plan: { status_def: { id: string } | null } }>(request.get(`/api/track/plans/${plan.id}`));
    expect(got.plan.status_def?.id).toBe(review.id);

    // 3) Ajustes › Estados de project: Web dice que hereda de Eng y pasa a tener los suyos.
    await page.goto('/en/app/track/settings?tab=project-statuses', { waitUntil: 'networkidle' });
    const settings = page.getByTestId('tp-statuses-settings');
    await settings.getByTestId('tp-statuses-scope').click();
    await expect(page.getByTestId('tp-statuses-scope-menu')).toBeVisible();
    await page.keyboard.type(web.name);
    await page.keyboard.press('Enter');
    await expect(settings.getByTestId('tp-statuses-inherits')).toHaveAttribute('data-source', eng.id);
    const own = page.waitForResponse((r) => r.url().endsWith('/api/track/plan-statuses') && r.request().method() === 'POST');
    await settings.getByTestId('tp-statuses-own').click();
    expect((await own).status()).toBe(200);
    // Copió los de Eng (con Review) y el project pasó al Review de Web.
    await expect(settings.getByTestId('tp-statuses-cat-in_progress').getByTestId('tp-status-row')).toHaveCount(2);
    const webReview = (await statuses(request)).rows.find((s) => s.project_id === web.id && s.name === review.name);
    expect(webReview).toBeTruthy();
    await expect
      .poll(async () => (await ok<{ plan: { status_def: { id: string } | null } }>(request.get(`/api/track/plans/${plan.id}`))).plan.status_def?.id)
      .toBe(webReview?.id);
    // Volver a heredar (del padre).
    await settings.getByTestId('tp-statuses-inherit').click();
    await expect(settings.getByTestId('tp-statuses-inherits')).toHaveAttribute('data-source', eng.id);

    // Sin scroll lateral a 390.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  } finally {
    if (planId) await request.delete(`/api/track/plans/${planId}`);
    await request.delete(`/api/track/projects/${web.id}`);
    await request.delete(`/api/track/projects/${eng.id}`);
  }
});
