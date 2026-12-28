import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Comentarios del PR de una tarea: un hilo que ya se resolvió en GitHub no aparece ni sale al agente con el
 * seguimiento. Con el GitHub falso de Fleet (FLEET_FAKE=1), que trae un hilo resuelto (7003 y su respuesta).
 * Selectores por testid, sin textos visibles de la app.
 */
test.setTimeout(300_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.CREW_SHOTS;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } }));
}

test('un hilo resuelto del PR no aparece ni vuelve al agente', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const { task } = await ok<{ task: { id: string } }>(
    page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', title: `Crew resolved ${uid()}`, prompt: 'Add a getting started section to the README.' } }),
  );
  await expect
    .poll(async () => ((await (await page.request.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 60_000 })
    .toBe('done');
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-open-pr').click();
  await page.getByTestId('crew-pr-submit').click();
  await expect(page.getByTestId('crew-pr-link')).toBeVisible({ timeout: 90_000 });

  const box = page.getByTestId('crew-pr-feedback');
  await page.getByTestId('crew-pr-feedback-load').click();
  await expect(box.getByTestId('crew-pr-check')).toHaveCount(1);
  // El hilo abierto y la conversación sí; el resuelto (y su respuesta) no.
  await expect(box.getByTestId('crew-pr-comment')).toHaveCount(2);
  await expect(box.locator('a[href$="#discussion_r7001"]')).toHaveCount(1);
  await expect(box.locator('a[href$="#discussion_r7003"], a[href$="#discussion_r7004"]')).toHaveCount(0);
  await expect(page.getByTestId('crew-follow-up-feedback')).toHaveAttribute('data-count', '3');

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page.context(), baseURL!, theme);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('crew-pr-feedback-load').click();
    await expect(box.getByTestId('crew-pr-comment')).toHaveCount(2);
    for (const phone of [false, true]) {
      await page.setViewportSize(phone ? PHONE : { width: 1280, height: 860 });
      await settle(page);
      await check(page, `crew pr feedback resolved ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      if (SHOTS) await box.screenshot({ path: `${SHOTS}/crew-prfb-${theme}-${phone ? 390 : 1280}.png` });
    }
  }
  await page.setViewportSize({ width: 1280, height: 860 });

  // Lo que sale al agente no lleva el hilo resuelto.
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  const sent = await ok<{ task: { currentPrompt: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(sent.task.currentPrompt).toContain('shared add() helper');
  expect(sent.task.currentPrompt).not.toContain('Rename tmp to total');
  expect(sent.task.currentPrompt).not.toContain('Done, thanks');
});
