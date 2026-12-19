import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Tablero agrupado por issue padre, como Linear: una columna por padre con sus
 * sub-issues (aunque Display oculte los sub-issues), "Sin issue padre" al
 * final; soltar una tarjeta en la columna de un padre la vuelve su sub-issue
 * (⌘Z lo deshace), y crear al pie de la columna crea el sub-issue. La lista no
 * ofrece este agrupado. A 390 sin scroll lateral; capturas en los cinco
 * aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string; title: string; parent_id?: string | null };

/** Un team con un padre de dos sub-issues y un issue suelto. */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Padres ${tag}` } }));
  const mk = (title: string, parentId?: string) =>
    ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, ...(parentId ? { parentId } : {}) } }));
  const parent = await mk('Checkout revamp');
  const one = await mk('Card form', parent.id);
  const two = await mk('Receipt email', parent.id);
  const loose = await mk('Loose task');
  return { tag, team: team.id, parent, one, two, loose };
}

const parentOf = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/track/issues/${id}`)).json()) as Issue).parent_id ?? null;
const column = (page: Page, key: string) => page.locator(`[data-testid="track-board-column"][data-group-key="${key}"]`);
const card = (page: Page, id: string) => page.locator(`.track-board-card[data-issue-key="${id}"]`);

test.beforeEach(() => {
  test.slow();
});

test('tablero por padre: columnas por padre con sus sub-issues, soltar lo vuelve sub-issue y ⌘Z lo saca', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  // sub=hide: aun con los sub-issues ocultos en Display, el tablero por padre los trae.
  await page.goto(`/en/app/track/team/${s.team}?group=parent&view=board&sub=hide`, { waitUntil: 'networkidle' });
  const parentCol = column(page, s.parent.id);
  await expect(parentCol).toBeVisible();
  await expect(parentCol).toHaveAttribute('data-track-drop', `parent:${s.parent.id}`);
  await expect(parentCol.locator('.track-board-card')).toHaveCount(2);
  await expect(card(page, s.one.id)).toBeVisible();
  await expect(card(page, s.two.id)).toBeVisible();
  // El padre y el suelto, en "Sin issue padre" (la última columna).
  const none = column(page, '');
  await expect(none).toHaveAttribute('data-track-drop', 'parent:none');
  await expect(none.locator(`[data-issue-key="${s.loose.id}"]`)).toBeVisible();
  await expect(none.locator(`[data-issue-key="${s.parent.id}"]`)).toBeVisible();
  const keys = await page.locator('[data-testid="track-board-column"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-group-key')));
  expect(keys[keys.length - 1]).toBe('');
  await expect(page.getByTestId('track-board-count').first()).toBeVisible();
  await shot(page, 'track-board-parent-1280');

  // Soltar el suelto en la columna del padre: queda como su sub-issue.
  await card(page, s.loose.id).dragTo(parentCol);
  await expect.poll(() => parentOf(request, s.loose.id)).toBe(s.parent.id);
  await expect(parentCol.locator(`[data-issue-key="${s.loose.id}"]`)).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => parentOf(request, s.loose.id)).toBeNull();

  // Soltar el padre en su propia columna no hace nada (un issue no es su propio padre).
  await card(page, s.parent.id).dragTo(parentCol);
  await settle(page);
  expect(await parentOf(request, s.parent.id)).toBeNull();

  // "Sin issue padre" saca a un sub-issue de su padre.
  await card(page, s.two.id).dragTo(none);
  await expect.poll(() => parentOf(request, s.two.id)).toBeNull();
});

test('crear al pie de la columna de un padre crea su sub-issue; la lista no ofrece el agrupado', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?group=parent&view=board`, { waitUntil: 'networkidle' });
  const parentCol = column(page, s.parent.id);
  await expect(parentCol).toBeVisible();
  await parentCol.locator('.track-quick-add-btn').click();
  const title = `Refund flow ${s.tag}`;
  await parentCol.getByRole('textbox').first().fill(title);
  await parentCol.getByRole('textbox').first().press('Enter');
  // La tarjeta nueva (ya guardada, con su id) queda en la columna del padre, y el servidor la tiene como sub-issue.
  const created = parentCol.locator(`.track-board-card[data-issue-key]:not([data-issue-key="${s.one.id}"]):not([data-issue-key="${s.two.id}"])`);
  await expect(created).toHaveCount(1);
  const createdId = (await created.getAttribute('data-issue-key'))!;
  await expect.poll(() => parentOf(request, createdId)).toBe(s.parent.id);

  // En la lista el agrupado por padre no está (Linear lo deja solo en el tablero) y la lista no se rompe.
  await page.goto(`/en/app/track/team/${s.team}?group=parent&view=list`, { waitUntil: 'networkidle' });
  await expect(page.locator(`[data-issue-row][data-issue-key="${s.loose.id}"]`).first()).toBeVisible();
  await expect(page.locator('[data-testid="track-group"][data-group-key="' + s.parent.id + '"]')).toHaveCount(0);
});

test('tablero por padre a 390 sin scroll lateral y en los cinco aspectos', async ({ page, request }) => {
  const s = await seed(request);
  for (const [size, label] of [
    [PHONE, '390'],
    [{ width: 1280, height: 800 }, '1280'],
  ] as const) {
    await page.setViewportSize(size);
    await page.goto(`/en/app/track/team/${s.team}?group=parent&view=board`, { waitUntil: 'networkidle' });
    await expect(column(page, s.parent.id)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        await shot(page, `track-board-parent-${label}-${look}-${scheme}`);
      }
    }
  }
});
