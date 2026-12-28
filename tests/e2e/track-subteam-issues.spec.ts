import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check } from './responsive-audit';

/**
 * Sub-teams como Linear: la lista de un team padre suma los issues de sus
 * sub-teams de todos los niveles (lista, tablero y pestañas), agrupa por team
 * y Display › Issues de sub-teams lo apaga. El sub-team ve solo lo suyo.
 * 1280 y 390, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string };

async function tree(request: APIRequestContext) {
  const tag = uid();
  const team = (name: string) => ok<{ id: string; slug: string }>(request.post('/api/track/projects', { data: { name: `${name} ${tag}` } }));
  const eng = await team('Eng');
  const web = await team('Web');
  const ios = await team('iOS');
  await ok(request.patch(`/api/track/projects/${web.id}`, { data: { parentId: eng.id } }));
  await ok(request.patch(`/api/track/projects/${ios.id}`, { data: { parentId: web.id } }));
  const issue = (teamId: string, title: string) => ok<Issue>(request.post(`/api/track/projects/${teamId}/issues`, { data: { title: `${title} ${tag}` } }));
  const issues = { eng: await issue(eng.id, 'Eng'), web: await issue(web.id, 'Web'), ios: await issue(ios.id, 'iOS') };
  return { eng, web, ios, issues };
}

const row = (page: Page, issue: Issue) => page.locator(`tr[data-issue-row][data-issue-id="${issue.id}"]`);

test.beforeEach(async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('1280: el team padre lista los issues de sus sub-teams, agrupa por team y Display lo apaga', async ({ page, request }) => {
  const { eng, web, issues } = await tree(request);
  await page.goto(`/en/app/track/team/${eng.id}`);
  for (const i of [issues.eng, issues.web, issues.ios]) await expect(row(page, i)).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId('track-scope-all').locator('.track-team-tab-count')).toHaveText('3');
  await shot(page, 'track-subteams-parent-1280');

  // Agrupar por team: un grupo por team.
  await page.getByTestId('track-display').click();
  await expect(page.getByTestId('track-display-panel')).toBeVisible();
  await page.getByTestId('track-group-by').click();
  await page.getByTestId('track-group-by-project').click();
  await expect(page.getByTestId('track-group')).toHaveCount(3);
  for (const id of [eng.id, web.id]) await expect(page.locator(`[data-testid="track-group"][data-group-key="${id}"]`)).toHaveCount(1);
  await shot(page, 'track-subteams-grouped-1280');

  // Display › Issues de sub-teams: apagado, solo los del team; se recuerda al volver.
  const toggle = page.getByTestId('track-show-subteam-issues');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(row(page, issues.web)).toHaveCount(0);
  await expect(row(page, issues.eng)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-display-panel')).toHaveCount(0);
  await expect(page.getByTestId('track-display')).toBeFocused();
  await page.reload();
  await expect(row(page, issues.eng)).toHaveCount(1, { timeout: 60_000 });
  await expect(row(page, issues.ios)).toHaveCount(0);
  await page.getByTestId('track-display').click();
  await page.getByTestId('track-show-subteam-issues').click();
  await expect(row(page, issues.ios)).toHaveCount(1);

  // El sub-team del medio: lo suyo y lo de su sub-team, no lo del padre.
  await page.goto(`/en/app/track/team/${web.id}`);
  await expect(row(page, issues.web)).toHaveCount(1, { timeout: 60_000 });
  await expect(row(page, issues.ios)).toHaveCount(1);
  await expect(row(page, issues.eng)).toHaveCount(0);
});

test('1280: un team sin sub-teams no muestra el interruptor', async ({ page, request }) => {
  const { ios, issues } = await tree(request);
  await page.goto(`/en/app/track/team/${ios.id}`);
  await expect(row(page, issues.ios)).toHaveCount(1, { timeout: 60_000 });
  await page.getByTestId('track-display').click();
  await expect(page.getByTestId('track-display-panel')).toBeVisible();
  await expect(page.getByTestId('track-show-subteam-issues')).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`390 ${scheme}: tablero del team padre con los issues de sus sub-teams, sin scroll lateral`, async ({ page, request }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(PHONE);
    const { eng, issues } = await tree(request);
    await page.goto(`/en/app/track/team/${eng.id}?view=board`);
    for (const i of [issues.eng, issues.web, issues.ios]) {
      await expect(page.locator(`.track-board [data-issue-id="${i.id}"]`).first()).toBeVisible({ timeout: 60_000 });
    }
    await check(page, `track-subteams-board-390-${scheme}`);
    await shot(page, `track-subteams-board-390-${scheme}`);
  });
}
