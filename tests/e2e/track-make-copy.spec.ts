import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * "Make a copy…" (como Linear): desde el menú "…" del issue y desde ⌘K sobre una fila se abre el
 * composer con lo del original; nada se crea hasta confirmar; la copia no lleva fecha ni comentarios.
 * Esc cierra sin crear ni dejar borrador. A 390 sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string; title: string; priority: string; due_date: string | null; description: string; estimate: number | null };

async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Copy ${tag}` } }));
  const original = await ok<Issue>(
    request.post(`/api/track/projects/${team.id}/issues`, {
      data: {
        title: `Export invoices ${tag}`,
        description: [{ type: 'text', text: 'Open Billing and press Export.' }],
        priority: 'high',
        dueDate: '2027-01-15',
        estimate: 3,
      },
    }),
  );
  return { tag, team: team.id, original };
}

async function issuesOf(request: APIRequestContext, team: string): Promise<Issue[]> {
  return (await ok<{ rows: Issue[] }>(request.get(`/api/track/issues?projectId=${team}&pageSize=50`))).rows;
}

test.beforeEach(() => {
  test.slow();
});

test('issue: "…" › Make a copy abre el composer con lo del original; Esc no crea; crear abre la copia', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });

  await page.locator('.track-detail-more').click();
  await page.getByTestId('track-menu-make-copy').click();
  const qc = page.getByTestId('track-qc');
  await expect(qc).toBeVisible();
  await expect(qc.locator('.track-qc-title')).toHaveValue(s.original.title);
  await expect(qc).toContainText('Open Billing and press Export.');
  await expect(qc.getByTestId('track-qc-chips')).toContainText('High');
  await shot(page, 'track-make-copy-1280');

  // Esc: no se creó nada y no queda un borrador que aparezca en el próximo issue nuevo.
  await page.keyboard.press('Escape');
  await expect(qc).toBeHidden();
  expect((await issuesOf(request, s.team)).length).toBe(1);

  // Otra vez, con otro título: se crea y se abre la copia.
  await page.locator('.track-detail-more').click();
  await page.getByTestId('track-menu-make-copy').click();
  await expect(qc).toBeVisible();
  await qc.locator('.track-qc-title').fill(`Export receipts ${s.tag}`);
  await qc.getByTestId('track-qc-create').click();
  await expect(qc).toBeHidden();
  await expect(page).not.toHaveURL(new RegExp(s.original.id));
  await expect(page.getByTestId('track-issue-title')).toHaveValue(`Export receipts ${s.tag}`);

  const all = await issuesOf(request, s.team);
  expect(all.length).toBe(2);
  const copy = all.find((i) => i.id !== s.original.id)!;
  expect(copy.title).toBe(`Export receipts ${s.tag}`);
  expect(copy.priority).toBe('high');
  expect(copy.estimate).toBe(3);
  expect(copy.description).toContain('Open Billing and press Export.');
  // La fecha es del original.
  expect(copy.due_date).toBeNull();
  // El original no cambió.
  const orig = all.find((i) => i.id === s.original.id)!;
  expect(orig.title).toBe(s.original.title);
  expect(orig.due_date).toBe('2027-01-15');
});

test('lista: ⌘K › Make a copy sobre una fila, y a 390 sin scroll lateral', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}`, { waitUntil: 'networkidle' });
  const row = page.locator('[data-issue-row]', { hasText: s.original.identifier }).first();
  await expect(row).toBeVisible();
  await row.hover();
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.cmdk-input').fill('make a copy');
  await page.locator('.cmdk').getByRole('option', { name: /Make a copy/ }).click();
  const qc = page.getByTestId('track-qc');
  await expect(qc).toBeVisible();
  await expect(qc.locator('.track-qc-title')).toHaveValue(s.original.title);
  await qc.getByTestId('track-qc-create').click();
  await expect(qc).toBeHidden();
  await expect.poll(async () => (await issuesOf(request, s.team)).length).toBe(2);
  // Sigue en la lista, con las dos filas.
  await expect(page.locator('[data-issue-row]', { hasText: s.original.title })).toHaveCount(2);

  // Teléfono, oscuro: el ítem se ve entero en el menú y el composer de la copia entra en 390.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });
  await page.locator('.track-detail-more').click();
  const item = page.getByTestId('track-menu-make-copy');
  await expect(item).toBeInViewport({ ratio: 1 });
  await item.click();
  await expect(qc).toBeVisible();
  await settle(page);
  await expect(qc.locator('.track-qc-title')).toHaveValue(s.original.title);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await shot(page, 'track-make-copy-390-dark');
  await page.keyboard.press('Escape');
  await expect(qc).toBeHidden();
});

test('con sub-issues: la casilla los copia debajo de la copia; sin marcarla no', async ({ page, request }) => {
  const s = await seed(request);
  const subs: Record<string, string> = {};
  for (const title of ['Write the query', 'Add the button']) {
    subs[title] = (await ok<{ id: string }>(request.post(`/api/track/projects/${s.team}/issues`, { data: { title: `${title} ${s.tag}`, parentId: s.original.id } }))).id;
  }
  // Un sub-issue de un sub-issue: también viaja, debajo de la copia de su padre (como Linear).
  await ok(request.post(`/api/track/projects/${s.team}/issues`, { data: { title: `Index the table ${s.tag}`, parentId: subs['Write the query'] } }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });
  const qc = page.getByTestId('track-qc');
  const openCopy = async () => {
    await page.locator('.track-detail-more').click();
    await page.getByTestId('track-menu-make-copy').click();
    await expect(qc).toBeVisible();
  };

  // Sin marcar: solo el issue.
  await openCopy();
  const box = qc.getByTestId('track-qc-copy-subs');
  await expect(box).toContainText('Also copy its 2 sub-issues');
  await expect(box.getByRole('checkbox')).not.toBeChecked();
  await qc.locator('.track-qc-title').fill(`Plain copy ${s.tag}`);
  await qc.getByTestId('track-qc-create').click();
  await expect(qc).toBeHidden();
  await expect(page.getByTestId('track-issue-title')).toHaveValue(`Plain copy ${s.tag}`);
  const top = async () => (await ok<{ rows: Issue[] }>(request.get(`/api/track/issues?projectId=${s.team}&topLevel=1&pageSize=50`))).rows;
  const plain = (await top()).find((i) => i.title === `Plain copy ${s.tag}`)!;
  expect((await ok<{ rows: Issue[] }>(request.get(`/api/track/issues/${plain.id}/children`))).rows).toHaveLength(0);

  // Marcada: la copia trae los dos sub-issues, y los del original siguen en el original.
  await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });
  await openCopy();
  await box.getByRole('checkbox').check();
  await shot(page, 'track-make-copy-subs-1280');
  await qc.locator('.track-qc-title').fill(`Full copy ${s.tag}`);
  await qc.getByTestId('track-qc-create').click();
  await expect(qc).toBeHidden();
  await expect(page.getByTestId('track-issue-title')).toHaveValue(`Full copy ${s.tag}`);
  await expect(page.getByText(`Write the query ${s.tag}`)).toBeVisible();
  await expect(page.getByText(`Add the button ${s.tag}`)).toBeVisible();
  const full = (await top()).find((i) => i.title === `Full copy ${s.tag}`)!;
  const kids = (await ok<{ rows: Issue[] }>(request.get(`/api/track/issues/${full.id}/children`))).rows;
  expect(kids.map((k) => k.title).sort()).toEqual([`Add the button ${s.tag}`, `Write the query ${s.tag}`]);
  expect((await ok<{ rows: Issue[] }>(request.get(`/api/track/issues/${s.original.id}/children`))).rows).toHaveLength(2);
  const query = kids.find((k) => k.title === `Write the query ${s.tag}`)!;
  expect(query.id).not.toBe(subs['Write the query']);
  const grand = (await ok<{ rows: Issue[] }>(request.get(`/api/track/issues/${query.id}/children`))).rows;
  expect(grand.map((g) => g.title)).toEqual([`Index the table ${s.tag}`]);
  // El nieto del original sigue en su lugar.
  expect((await ok<{ rows: Issue[] }>(request.get(`/api/track/issues/${subs['Write the query']}/children`))).rows).toHaveLength(1);

  // Un issue sin sub-issues no muestra la casilla. A 390 la casilla entra y mide 40px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/issues/${plain.id}`, { waitUntil: 'networkidle' });
  await openCopy();
  await expect(box).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto(`/en/app/track/issues/${s.original.id}`, { waitUntil: 'networkidle' });
  await openCopy();
  await expect(box).toBeVisible();
  expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await shot(page, 'track-make-copy-subs-390');
});
