import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track › Ajustes › Audit log: quién hizo qué en los issues. Crear y cambiar un issue deja una fila cada uno,
 * con la persona, el cambio (antes → después) y el link al issue; se filtra por acción y por texto; el CSV trae
 * lo mismo. A 390 sin scroll lateral y con filtros de 40px; capturas en los cinco aspectos, claro y oscuro.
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

type Issue = { id: string; identifier: string; title: string };

async function seed(request: APIRequestContext) {
  // El equipo lleva otro nombre: buscar por la etiqueta trae solo las filas del issue, no la del equipo creado.
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Audit ${uid()}` } }));
  const issue = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Export invoices ${tag}`, priority: 'low' } }));
  await ok(request.patch(`/api/track/issues/${issue.id}`, { data: { priority: 'urgent' } }));
  return { tag, team: team.id, issue };
}

const rows = (page: Page) => page.getByTestId('track-audit-row');

async function openAudit(page: Page, q: string) {
  await page.goto('/en/app/track/settings?tab=audit', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-audit')).toBeVisible();
  await page.getByTestId('track-audit').getByRole('searchbox').fill(q);
}

test.beforeEach(() => {
  test.slow();
});

test('crear y cambiar un issue queda en el audit log, se filtra por acción y el CSV trae lo mismo', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAudit(page, s.tag);

  // Dos filas de este issue: creado y cambiado, con la persona y el link al issue.
  await expect(rows(page)).toHaveCount(2);
  const changed = rows(page).filter({ hasText: 'changed' });
  const created = rows(page).filter({ hasText: 'created' });
  await expect(changed).toHaveCount(1);
  await expect(created).toHaveCount(1);
  await expect(changed.locator('strong')).not.toBeEmpty();
  await expect(changed.getByRole('link')).toHaveAttribute('href', new RegExp(`/app/track/issues/${s.issue.id}$`));
  // El cambio dice el antes y el después.
  const detail = changed.getByTestId('track-audit-detail');
  await expect(detail).toContainText(/low/i);
  await expect(detail).toContainText(/urgent/i);
  await shot(page, 'track-audit-1280');

  // Filtro por acción: solo los cambios.
  await page.getByTestId('track-audit-action').selectOption('issue.updated');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('changed');
  await page.getByTestId('track-audit-action').selectOption('issue.deleted');
  await expect(rows(page)).toHaveCount(0);
  await page.getByTestId('track-audit-action').selectOption('');
  await expect(rows(page)).toHaveCount(2);

  // El CSV lleva los mismos filtros y las mismas filas.
  const href = await page.getByTestId('track-audit-export').getAttribute('href');
  expect(href).toContain('format=csv');
  expect(href).toContain(s.tag);
  const csv = await request.get(href!);
  expect(csv.headers()['content-type']).toContain('text/csv');
  const text = await csv.text();
  expect(text).toContain(s.issue.title);
  expect(text.trim().split('\n').length).toBe(3);
});

test('audit log a 390 sin scroll lateral, filtros de 40px y en los cinco aspectos', async ({ page, request }) => {
  const s = await seed(request);
  for (const [size, label] of [
    [PHONE, '390'],
    [{ width: 1280, height: 800 }, '1280'],
  ] as const) {
    await page.setViewportSize(size);
    await openAudit(page, s.tag);
    await expect(rows(page)).toHaveCount(2);
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    // En el teléfono los filtros y el export se tocan con el dedo: 40px o más.
    if (label === '390') {
      for (const id of ['track-audit-action', 'track-audit-actor', 'track-audit-from', 'track-audit-export']) {
        expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(40);
      }
    }
    await rows(page).first().scrollIntoViewIfNeeded();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        await shot(page, `track-audit-${label}-${look}-${scheme}`);
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
  }
});
