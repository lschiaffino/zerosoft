import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Crew › coordinador: juntar en un solo PR las partes de un pedido repartido (lib/crew/merge3, core openGroupPr), con
 * el corredor falso (CREW_RUNNER_FAKE=1) y el GitHub falso de Fleet (FLEET_FAKE=1). Cada parte del corredor falso deja
 * su README.md; con la misma ronda quedan iguales y se juntan, con rondas distintas se pisan en las mismas líneas.
 * Sin textos visibles en los selectores: testids, roles y atributos data-*.
 */
test.setTimeout(180_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{
    connections: Array<{ kind: string; selected: string[] }>;
  }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(
    request.post('/api/fleet/connections', {
      data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] },
    }),
  );
}

async function waitStatus(request: APIRequestContext, id: string, status = 'done') {
  await expect
    .poll(
      async () =>
        (
          (await (await request.get(`/api/crew/tasks/${id}`)).json()) as {
            task?: { status: string };
          }
        ).task?.status,
      { timeout: 30_000 },
    )
    .toBe(status);
}

type Part = { id: string; group: { id: string } };

async function splitGroup(request: APIRequestContext, tag: string): Promise<Part[]> {
  const { tasks } = await ok<{ tasks: Part[] }>(
    request.post('/api/crew/groups', {
      data: {
        repo: 'acme/web',
        request: `Clean up the login ${tag}\n- Fix the redirect loop\n- Update the README\n- Break on purpose`,
        parts: [
          { title: `Redirect loop ${tag}`, prompt: 'Fix the redirect loop' },
          { title: 'README', prompt: 'Update the README' },
          { title: 'Broken part', prompt: 'Break on purpose [fail]' },
        ],
      },
    }),
  );
  await waitStatus(request, tasks[0].id);
  await waitStatus(request, tasks[1].id);
  await waitStatus(request, tasks[2].id, 'failed');
  return tasks;
}

async function followUp(request: APIRequestContext, id: string, prompt: string) {
  await ok(request.post(`/api/crew/tasks/${id}/follow-up`, { data: { prompt } }));
  await waitStatus(request, id);
}

test('juntar las partes en un PR, subir lo nuevo y avisar cuando dos partes se pisan', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const tag = uid();
  const tasks = await splitGroup(page.request, tag);
  const groupId = tasks[0].group.id;

  await page.goto(`/en/app/crew/t/${tasks[0].id}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByTestId('crew-group-progress')).toHaveAttribute('data-done', '2');
  await expect(page.getByTestId('crew-group-pr')).toHaveCount(0);
  // El diálogo dice qué partes entran y cuál queda afuera; Esc lo cierra sin abrir nada.
  await page.getByTestId('crew-group-join').click();
  const dialog = page.getByTestId('crew-group-join-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('crew-group-join-parts')).toHaveAttribute('data-count', '2');
  await expect(page.getByTestId('crew-group-join-left')).toHaveAttribute('data-count', '1');
  await expect(page.getByTestId('crew-group-join-title')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await sql('SELECT id FROM crew_groups WHERE id = ?', [groupId])).toHaveLength(0);

  await page.getByTestId('crew-group-join').click();
  await page.getByTestId('crew-group-join-title').fill(`Login cleanup ${tag}`);
  await page.getByTestId('crew-group-join-submit').click();
  await expect(dialog).toBeHidden();
  const link = page.getByTestId('crew-group-pr');
  await expect(link).toHaveAttribute('data-number', '101');
  await expect(link).toHaveAttribute('href', /^https:\/\/github\.com\/acme\/web\/pull\/101$/);
  const [row] = await sql('SELECT branch, parts FROM crew_groups WHERE id = ?', [groupId]);
  expect(String(row.branch)).toMatch(/^crew\//);
  expect(JSON.parse(String(row.parts))).toEqual([1, 2]);
  // Nada nuevo en las partes: no se ofrece subir, y el servidor tampoco sube un commit vacío.
  await expect(page.getByTestId('crew-group-push')).toHaveCount(0);
  const again = await page.request.post('/api/crew/groups/pr', {
    data: { group: groupId },
  });
  expect(again.status()).toBe(409);
  expect(((await again.json()) as { error: string }).error).toBe('no_new_changes');

  // Las dos partes reciben el mismo seguimiento: sus README vuelven a coincidir y lo nuevo se sube al mismo PR.
  await followUp(page.request, tasks[0].id, 'One more line');
  await followUp(page.request, tasks[1].id, 'One more line');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const before = String((await sql('SELECT pr_sha FROM crew_groups WHERE id = ?', [groupId]))[0].pr_sha);
  await page.getByTestId('crew-group-push').click();
  await expect(page.getByTestId('crew-group-pushed')).toBeVisible();
  await expect(page.getByTestId('crew-group-push')).toHaveCount(0);
  expect(String((await sql('SELECT pr_sha FROM crew_groups WHERE id = ?', [groupId]))[0].pr_sha)).not.toBe(before);

  // Ahora solo una cambia el README: las dos tocaron las mismas líneas y no se sube nada.
  await followUp(page.request, tasks[0].id, 'Yet another line');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const sha = String((await sql('SELECT pr_sha FROM crew_groups WHERE id = ?', [groupId]))[0].pr_sha);
  await page.getByTestId('crew-group-push').click();
  const conflicts = page.getByTestId('crew-group-conflicts');
  await expect(conflicts).toBeVisible();
  await expect(page.getByTestId('crew-group-conflict')).toHaveAttribute('data-path', 'README.md');
  expect(String((await sql('SELECT pr_sha FROM crew_groups WHERE id = ?', [groupId]))[0].pr_sha)).toBe(sha);
});

test('solo quien repartió el pedido junta las partes', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const tasks = await splitGroup(page.request, uid());
  const groupId = tasks[0].group.id;
  // Otra persona del workspace, con el mismo repo: no ve el grupo, no puede juntarlo y no ve el PR.
  const email = `crew-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  let team = (await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', 'demo')", [team]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  await connect(ctx.request);
  const res = await ctx.request.post('/api/crew/groups/pr', {
    data: { group: groupId },
  });
  expect(res.status()).toBe(404);
  await ok(page.request.post('/api/crew/groups/pr', { data: { group: groupId } }));
  const seen = await ok<{ tasks: unknown[]; groupPr: unknown }>(ctx.request.get(`/api/crew/tasks?group=${encodeURIComponent(groupId)}`));
  expect(seen.tasks).toEqual([]);
  expect(seen.groupPr).toBeNull();
  await ctx.close();
});

test('el grupo con el PR, el diálogo y el aviso de conflicto se ven bien en los cinco aspectos, a 1280 y 390, claro y oscuro', async ({
  browser,
  baseURL,
  request,
}) => {
  // Siete combinaciones de aspecto, tema y ancho, con tres vistas cada una.
  test.setTimeout(420_000);
  await connect(request);
  const tasks = await splitGroup(request, uid());
  const conflicted = await splitGroup(request, uid());
  await followUp(request, conflicted[0].id, 'One more line');
  await ok(request.post('/api/crew/groups/pr', { data: { group: tasks[0].group.id } }));
  // La lista del grupo trae el PR que junta las partes (en next dev, esto además compila la ruta antes de abrir la página).
  const listed = await ok<{ groupPr: { number: number; parts: number[] } | null }>(request.get(`/api/crew/tasks?group=${encodeURIComponent(tasks[0].group.id)}`));
  expect(listed.groupPr).toMatchObject({ number: 101, parts: [1, 2] });
  const combos = [
    { look: 'current' as const, theme: 'light' as const, phone: false },
    { look: 'current' as const, theme: 'dark' as const, phone: false },
    ...LOOKS.map((look, i) => ({
      look,
      theme: i % 2 ? ('dark' as const) : ('light' as const),
      phone: true,
    })),
  ];
  try {
    for (const { look, theme, phone } of combos) {
      const ctx = await browser.newContext({
        baseURL,
        viewport: phone ? PHONE : { width: 1280, height: 860 },
        ...(phone ? { hasTouch: true, isMobile: true } : {}),
      });
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      await switchLook(page, look, request);
      const label = `crew group pr ${look} ${theme} ${phone ? 390 : 1280}`;
      await page.goto(`/en/app/crew/t/${tasks[1].id}`, {
        waitUntil: 'domcontentloaded',
      });
      await settle(page);
      await expect(page.getByTestId('crew-group-pr')).toBeVisible();
      await check(page, `${label} with pr`, { tap: phone });
      await page.goto(`/en/app/crew/t/${conflicted[0].id}`, {
        waitUntil: 'domcontentloaded',
      });
      await settle(page);
      await page.getByTestId('crew-group-join').click();
      await expect(page.getByTestId('crew-group-join-dialog')).toBeVisible();
      await check(page, `${label} join dialog`, { tap: phone });
      await page.getByTestId('crew-group-join-submit').click();
      await expect(page.getByTestId('crew-group-conflicts')).toBeVisible();
      await check(page, `${label} conflict`, { tap: phone });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
