import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track, grupos de labels como en Linear: el menú L muestra "Grupo › Label",
 * no ofrece el grupo mismo, y en un grupo de una opción elegir otro label
 * reemplaza al que estaba. En los ajustes del team el grupo pasa a admitir
 * varios y entonces se suman.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Label = { id: string; name: string; multi_select?: number };
type Issue = { id: string; labels: string };

const labelIds = async (request: APIRequestContext, id: string) =>
  (JSON.parse(((await (await request.get(`/api/track/issues/${id}`)).json()) as Issue).labels || '[]') as Array<{ id: string }>).map((l) => l.id);

async function hoverRow(page: Page, id: string) {
  const row = page.locator(`[data-issue-key="${id}"]`).first();
  await expect(row).toBeVisible();
  await row.hover();
}

/**
 * L sobre la fila abre la paleta de labels. Recién llegada la página la fila ya se ve con el HTML del servidor y la
 * L puede caer antes de que la app escuche el hover y el atajo: se repite hasta que abre, sin volver a apretarla con
 * la paleta ya abierta (la "l" iría al campo).
 */
async function openLabels(page: Page, id: string) {
  const palette = page.locator('.cmdk');
  await expect(async () => {
    if ((await palette.count()) === 0) {
      await hoverRow(page, id);
      await page.keyboard.press('l');
    }
    await expect(palette).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test('Track: grupos de labels de una o varias opciones', async ({ page, request }) => {
  const u = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Groups ${u}` } }));
  const group = await ok<Label>(request.post('/api/track/labels', { data: { name: `Type ${u}` } }));
  const bug = await ok<Label>(request.post('/api/track/labels', { data: { name: `Bug ${u}`, parentId: group.id } }));
  const feature = await ok<Label>(request.post('/api/track/labels', { data: { name: `Feature ${u}`, parentId: group.id } }));
  const issue = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Grupos ${u}`, labels: [{ id: bug.id }] } }));
  expect(await labelIds(request, issue.id)).toEqual([bug.id]);

  await page.goto(`/en/app/track/team/${team.id}`);
  const palette = page.locator('.cmdk');

  // L: los dos labels del grupo con su nombre delante y sin el grupo como opción.
  await openLabels(page, issue.id);
  await page.keyboard.type(u);
  await expect(palette.getByRole('option', { name: new RegExp(`Type ${u} › `) })).toHaveCount(2);
  await palette.locator(`[data-action="label:${feature.id}"]`).click();
  // Grupo de una opción: Feature reemplaza a Bug.
  await expect.poll(() => labelIds(request, issue.id)).toEqual([feature.id]);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // Ajustes del team › Labels: el grupo admite varios.
  const drawer = page.getByTestId('track-project-drawer');
  await expect(async () => {
    if (!(await drawer.isVisible())) await page.getByTestId('track-project-settings').click();
    await expect(drawer).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await drawer.getByTestId('track-settings-tab-labels').click();
  const multi = drawer.locator(`[data-testid="track-label-row"][data-label-id="${group.id}"]`).getByTestId('track-label-multi');
  await expect(multi).not.toBeChecked();
  await multi.check();
  await expect
    .poll(async () => ((await (await request.get('/api/track/labels')).json()) as { rows: Label[] }).rows.find((l) => l.id === group.id)?.multi_select)
    .toBe(1);
  await expect(multi).toBeChecked();
  // Un label suelto (sin hijos) no tiene la opción.
  await expect(drawer.locator(`[data-testid="track-label-row"][data-label-id="${bug.id}"]`).getByTestId('track-label-multi')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // Ahora Bug se suma a Feature.
  await page.reload();
  await openLabels(page, issue.id);
  await page.keyboard.type(`Bug ${u}`);
  // El nombre exacto de un label que existe no ofrece crearlo de nuevo.
  await expect(palette.getByRole('option')).toHaveCount(1);
  await palette.locator(`[data-action="label:${bug.id}"]`).click();
  await expect.poll(async () => (await labelIds(request, issue.id)).sort()).toEqual([bug.id, feature.id].sort());
});
