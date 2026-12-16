import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * CRM › Espacio de ventas (como el Sales Workspace de HubSpot): en una página, la reunión de hoy, las
 * tareas vencidas y de hoy con el botón de la cola, el lead abierto y las aperturas y clicks del
 * comprador. Se llega desde el sidebar y desde Cmd+K; cada cifra lleva a su lista. A 1280 y 390, claro y
 * oscuro, sin scroll lateral, y en los cinco aspectos. Datos propios en un workspace propio; el evento de
 * apertura se escribe en la base (el pixel no cuenta los primeros segundos después del envío).
 */
ownWorkspace('crm-workspace');

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

/** 'YYYY-MM-DD HH:MM' en UTC, `days` días corrido. El minuto de ahora siempre es "hoy", en cualquier zona. */
function at(days = 0): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function seed(request: APIRequestContext, tag: string) {
  const contact = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Wanda', lastName: `Desk ${tag}`, email: `wanda-${tag}@ws-e2e.io` } }),
  );
  await ok(request.post('/api/crm/activities', { data: { type: 'meeting', subject: `Demo ${tag}`, dueAt: at(), durationMin: 30, contactId: contact.id } }));
  await ok(request.post('/api/crm/activities', { data: { type: 'task', subject: `Late ${tag}`, dueAt: at(-2), contactId: contact.id } }));
  await ok(request.post('/api/crm/activities', { data: { type: 'task', subject: `Today ${tag}`, dueAt: at() } }));
  await ok(request.post('/api/crm/leads', { data: { name: `Lead ${tag}`, contactId: contact.id } }));
  // El email con seguimiento y lo que hizo el comprador (abrir y hacer click).
  const [{ user_id: workspaceId }] = await sql('SELECT user_id FROM crm_contacts WHERE id = ?', [contact.id]);
  const emailId = `ws-${tag}`;
  await sql(
    "INSERT INTO crm_emails (id, user_id, contact_id, gmail_id, direction, subject, sent_at) VALUES (?, ?, ?, ?, 'out', ?, datetime('now', '-1 hour'))",
    [emailId, String(workspaceId), contact.id, `g-${tag}`, `Proposal ${tag}`],
  );
  for (const [kind, url] of [['open', ''], ['click', 'https://www.acme-ws.test/pricing']] as const) {
    await sql("INSERT INTO crm_email_events (id, user_id, email_id, kind, url, user_agent, created_at) VALUES (?, ?, ?, ?, ?, 'Mozilla/5.0', datetime('now'))", [
      `${emailId}-${kind}`,
      String(workspaceId),
      emailId,
      kind,
      url,
    ]);
  }
  return { contact };
}

test('el día del vendedor: reunión, tareas con la cola, lead y aperturas; sidebar y Cmd+K', async ({ page, request }) => {
  test.setTimeout(240_000);
  const tag = uid();
  const { contact } = await seed(request, tag);
  await page.setViewportSize(DESKTOP);

  // Desde el sidebar del CRM, que marca la página abierta. (La página se abre una vez antes: en `next dev`,
  // compilarla a mitad de la navegación la corta.)
  await page.goto('/en/app/crm/workspace', { waitUntil: 'networkidle' });
  await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
  await page.locator('a[href="/en/app/crm/workspace"]').first().click();
  await expect(page).toHaveURL(/\/en\/app\/crm\/workspace$/, NAV);
  await expect(page.locator('a[href="/en/app/crm/workspace"][aria-current="page"]').first()).toBeVisible();

  // Las cifras cuentan lo de este workspace (un reintento suma lo de la pasada anterior: al menos esto).
  const stat = async (id: string) => Number(await page.getByTestId(`crm-ws-stat-${id}`).locator('.stat-num').textContent());
  await expect(page.getByTestId('crm-ws-meeting').filter({ hasText: `Demo ${tag}` })).toBeVisible(NAV);
  expect(await stat('meetings')).toBeGreaterThanOrEqual(1);
  expect(await stat('tasks')).toBeGreaterThanOrEqual(2);
  expect(await stat('leads')).toBeGreaterThanOrEqual(1);
  expect(await stat('feed')).toBeGreaterThanOrEqual(2);

  const tasks = page.getByTestId('crm-ws-task');
  await expect(tasks.filter({ hasText: `Late ${tag}` })).toHaveAttribute('data-overdue', 'true');
  await expect(tasks.filter({ hasText: `Today ${tag}` })).toHaveAttribute('data-overdue', 'false');
  await expect(page.getByTestId('crm-ws-lead').filter({ hasText: `Lead ${tag}` })).toBeVisible();
  const feed = page.getByTestId('crm-ws-feed-row').filter({ hasText: tag });
  await expect(feed).toHaveCount(2);
  await expect(feed.first()).toHaveAttribute('data-kind', 'click');
  await expect(feed.first()).toContainText('acme-ws.test');
  await expect(feed.nth(1)).toHaveAttribute('data-kind', 'open');
  await expect(feed.nth(1)).toContainText(`Proposal ${tag}`);
  await noSideScroll(page);

  // El comprador lleva a su contacto.
  await expect(feed.first().getByRole('link').first()).toHaveAttribute('href', `/en/app/crm/contacts/${contact.id}`);

  // "Empezar" abre la cola de trabajo de la persona con lo vencido y lo de hoy.
  const start = page.getByTestId('crm-ws-start-queue');
  await expect(start).toHaveAttribute('href', /^\/en\/app\/crm\/tasks\/queue\?scope=due&owner=[\w-]+$/);
  await page.goto((await start.getAttribute('href'))!, { waitUntil: 'networkidle' });
  // La cola arranca por la más vieja: la vencida (de esta pasada o de un reintento).
  await expect(page.getByText(/Late [a-z0-9]{6}/).first()).toBeVisible(NAV);

  // Cmd+K la encuentra y la abre.
  await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
  const input = page.getByRole('combobox', { name: 'Search' });
  await expect(async () => {
    if (!(await input.isVisible())) {
      await page.keyboard.press('ControlOrMeta+k');
      await expect(input).toBeVisible({ timeout: 1000 });
    }
    await input.fill('');
    await input.fill('sales workspace');
    await page.getByRole('option', { name: /sales workspace/i }).first().click({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/en\/app\/crm\/workspace/, { timeout: 15_000 });
  }).toPass({ timeout: 120_000 });
  await expect(page.getByTestId('crm-ws-stats')).toBeVisible();
});

test('a 390 en oscuro y en los cinco aspectos: se lee y no hay scroll lateral', async ({ page, request, context }) => {
  test.setTimeout(300_000);
  const tag = uid();
  await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [size, viewport, theme] of [
        ['1280', DESKTOP, 'light'],
        ['390', PHONE, 'dark'],
      ] as const) {
        await page.setViewportSize(viewport);
        await setTheme(context, baseURL, theme);
        await page.goto('/en/app/crm/workspace', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.getByTestId('crm-ws-feed-row').first()).toBeVisible(NAV);
        await noSideScroll(page);
        // Lo que se lee: el nombre de la tarea no queda del mismo color que su fondo.
        const name = page.getByTestId('crm-ws-task').first().locator('.crm-ws-name');
        const colors = await name.evaluate((el) => {
          let node: Element | null = el;
          let bg = 'rgba(0, 0, 0, 0)';
          while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
            bg = getComputedStyle(node).backgroundColor;
            node = node.parentElement;
          }
          return { ink: getComputedStyle(el).color, bg };
        });
        expect(colors.ink, `${look} ${theme}`).not.toBe(colors.bg);
        if (size === '390') {
          // El botón de la cola se toca con el dedo.
          const box = await page.getByTestId('crm-ws-start-queue').boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
        }
        await page.screenshot({ path: test.info().outputPath(`crm-workspace-${look}-${size}-${theme}.png`), fullPage: true });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
