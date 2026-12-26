import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * "Convert to project" (como Linear): desde el menú "…" del issue y desde ⌘K.
 * El project toma el título, la descripción, el responsable (lead), la
 * prioridad, las fechas y el team; el issue y sus sub-issues quedan en el
 * project como issues sueltos; la página del project lo cuenta en su historial.
 * A 390 px, en oscuro y en los cinco aspectos, el menú se usa con el dedo.
 * Todo por testid, rol y lo que devuelve la API. Borra lo que crea.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

type Issue = { id: string; identifier: string; plan_id: string | null; parent_id: string | null };
type Plan = { id: string; name: string; description: string; lead_id: string | null; priority: string; start_date: string | null; target_date: string | null; lead_team_id: string | null };

async function seed(request: APIRequestContext) {
  const tag = uid();
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Convert ${tag}` } }));
  const parent = await ok<Issue>(
    request.post(`/api/track/projects/${team.id}/issues`, {
      data: {
        title: `Checkout redesign ${tag}`,
        description: [{ type: 'text', text: 'Rebuild the checkout in **three** steps.' }],
        priority: 'high',
        assigneeId: me,
        startDate: '2027-02-01',
        dueDate: '2027-03-15',
      },
    }),
  );
  const subs = await Promise.all(
    ['Cart', 'Payment'].map((n) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${n} ${tag}`, parentId: parent.id } }))),
  );
  return { tag, me, team: team.id, parent, subs };
}

async function cleanup(request: APIRequestContext, team: string, planIds: string[]) {
  for (const id of planIds) await request.delete(`/api/track/plans/${id}`);
  await request.delete(`/api/track/projects/${team}`);
}

const planIdFromUrl = (url: string) => /\/projects\/([0-9a-f-]{36})/.exec(url)?.[1] ?? '';

test.beforeEach(() => {
  test.slow();
});

test('Convertir en project desde el menú "…": hereda los datos y se lleva los sub-issues', async ({ page, request }) => {
  const s = await seed(request);
  const plans: string[] = [];
  try {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${s.parent.id}`, { waitUntil: 'networkidle' });
    await page.locator('.track-detail-more').click();
    const item = page.getByTestId('track-convert-project');
    await expect(item).toBeVisible();
    await item.click();

    // Abre la página del project nuevo.
    await page.waitForURL(/\/en\/app\/track\/projects\/[0-9a-f-]{36}/);
    const planId = planIdFromUrl(page.url());
    plans.push(planId);
    await expect(page.getByTestId('tp-plan-page')).toBeVisible();

    const { plan } = await ok<{ plan: Plan }>(request.get(`/api/track/plans/${planId}`));
    expect(plan.name).toBe(`Checkout redesign ${s.tag}`);
    expect(plan.description).toBe('Rebuild the checkout in **three** steps.');
    expect(plan.lead_id).toBe(s.me);
    expect(plan.priority).toBe('high');
    expect(plan.start_date).toBe('2027-02-01');
    expect(plan.target_date).toBe('2027-03-15');
    expect(plan.lead_team_id).toBe(s.team);

    // El issue y sus sub-issues quedan en el project, sin la relación padre-hijo.
    for (const i of [s.parent, ...s.subs]) {
      const now = await ok<Issue>(request.get(`/api/track/issues/${i.id}`));
      expect(now.plan_id).toBe(planId);
      expect(now.parent_id).toBeNull();
    }

    // El historial del project lo cuenta.
    const events = await ok<{ events: Array<{ type: string }> }>(request.get(`/api/track/plans/${planId}/updates`));
    expect(events.events.map((e) => e.type)).toContain('converted_from_issue');
  } finally {
    await cleanup(request, s.team, plans);
  }
});

test('Convertir en project con ⌘K; un issue archivado no se convierte', async ({ page, request }) => {
  const s = await seed(request);
  const plans: string[] = [];
  try {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/issues/${s.subs[0].id}`, { waitUntil: 'networkidle' });
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('.cmdk');
    await expect(palette).toBeVisible();
    await page.locator('.cmdk-input').fill('convert');
    const action = palette.locator('[data-action="convert-project"]');
    await expect(action).toHaveCount(1);
    await action.click();
    await page.waitForURL(/\/en\/app\/track\/projects\/[0-9a-f-]{36}/);
    const planId = planIdFromUrl(page.url());
    plans.push(planId);
    // Un sub-issue convertido sale de su padre; el padre no se toca.
    const sub = await ok<Issue>(request.get(`/api/track/issues/${s.subs[0].id}`));
    expect(sub.plan_id).toBe(planId);
    expect(sub.parent_id).toBeNull();
    const parent = await ok<Issue>(request.get(`/api/track/issues/${s.parent.id}`));
    expect(parent.plan_id).toBeNull();

    // Archivado: la API lo rechaza.
    // Sin archive: true la misma ruta restaura en lugar de archivar.
    const archived = await ok<{ archived: number }>(request.post('/api/track/archive', { data: { issueIds: [s.subs[1].id], archive: true } }));
    expect(archived.archived).toBe(1);
    const res = await request.post(`/api/track/issues/${s.subs[1].id}/convert-to-project`);
    expect(res.status()).toBe(400);
    // Un issue de otro lado (o que no existe) no se encuentra.
    expect((await request.post('/api/track/issues/00000000-0000-4000-8000-000000000000/convert-to-project')).status()).toBe(404);
  } finally {
    await cleanup(request, s.team, plans);
  }
});

test('El menú del issue con "Convertir en project" en los cinco aspectos, a 390 y en oscuro', async ({ browser, request, baseURL }) => {
  test.setTimeout(600_000);
  const s = await seed(request);
  try {
    for (const [i, look] of LOOKS.entries()) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      const theme = i % 2 ? 'dark' : 'light';
      for (const phone of [true, false]) {
        const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
        await setTheme(ctx, baseURL!, phone ? theme : theme === 'dark' ? 'light' : 'dark');
        const page = await ctx.newPage();
        await page.goto(`/en/app/track/issues/${s.parent.id}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await page.locator('.track-detail-more').click();
        await expect(page.getByTestId('track-convert-project')).toBeVisible();
        // El menú: sin scroll lateral ni cortes, y sus ítems se tocan con el dedo (lo de atrás es la página del issue).
        await check(page, `track convert ${look} ${phone ? 390 : 1280} menu`, { tap: phone, ignore: /^(tap|hover) (?!button\.track-menu-item)/ });
        if (phone) expect((await page.getByTestId('track-convert-project').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(39.5);
        // Esc cierra el menú sin convertir nada.
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('track-convert-project')).toHaveCount(0);
        await ctx.close();
      }
    }
    expect((await ok<Issue>(request.get(`/api/track/issues/${s.parent.id}`))).plan_id).toBeNull();
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    await cleanup(request, s.team, []);
  }
});
