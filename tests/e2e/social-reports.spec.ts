import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Social: reportes por email desde la analítica. Programar uno semanal para
 * sí, verlo en la lista, editarlo a mensual, ver la vista previa del email y
 * frenarlo; Esc cierra; a 390 px sin scroll horizontal, en claro y oscuro.
 * Workspace propio; una cuenta y una publicación directo en la base.
 */

const email = ownWorkspace('social-reports');
test.describe.configure({ mode: 'serial' });

const rid = () => crypto.randomUUID();

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

let seeded = false;
async function seed() {
  if (seeded) return;
  const [u] = await sql('SELECT id FROM users WHERE email = ?', [email]);
  const ws = String(u.id);
  const now = new Date().toISOString();
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const acc = rid();
  await sql(`INSERT INTO social_accounts (id, workspace_id, network, external_id, name, followers, created_at, updated_at) VALUES (?, ?, 'linkedin', ?, 'Reportes e2e', 120, ?, ?)`, [acc, ws, rid(), now, now]);
  const pid = rid();
  await sql(`INSERT INTO social_posts (id, workspace_id, created_by, text, status, published_at, created_at, updated_at) VALUES (?, ?, ?, 'Publicación del reporte e2e', 'published', ?, ?, ?)`, [pid, ws, ws, at, at, at]);
  await sql(
    `INSERT INTO social_post_targets (id, post_id, account_id, workspace_id, status, published_at, impressions, reach, engagement, clicks, metrics_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'published', ?, 400, 380, 25, 4, ?, ?, ?)`,
    [rid(), pid, acc, ws, at, now, at, at],
  );
  seeded = true;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

test('Social: programar, editar, ver y frenar un reporte por email', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await seed();
  await page.goto('/en/app/social/analytics', { waitUntil: 'networkidle' });

  const open = page.getByTestId('sc-reports-open');
  await open.click();
  const dialog = page.getByTestId('sc-reports');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('sc-reports-empty')).toBeVisible();
  // El owner se ve en la lista de destinatarios, elegido de entrada.
  const recipients = dialog.getByTestId('sc-reports-recipients').getByRole('checkbox');
  await expect(recipients).toHaveCount(1);
  await expect(recipients.first()).toBeChecked();

  // Semanal, el miércoles a las 9.
  await dialog.getByTestId('sc-reports-weekday').selectOption('3');
  await dialog.getByTestId('sc-reports-hour').selectOption('9');
  const created = page.waitForResponse((r) => r.url().includes('/api/social/reports') && r.request().method() === 'POST');
  await dialog.getByTestId('sc-reports-submit').click();
  expect((await created).status()).toBe(201);
  const rows = dialog.getByTestId('sc-reports-row');
  await expect(rows).toHaveCount(1);

  // Se edita a mensual, día 15.
  await rows.first().getByTestId('sc-reports-edit').click();
  await expect(rows.first()).toHaveAttribute('aria-current', 'true');
  await dialog.getByTestId('sc-reports-frequency').selectOption('monthly');
  await dialog.getByTestId('sc-reports-monthday').selectOption('15');
  const saved = page.waitForResponse((r) => r.url().includes('/api/social/reports?id=') && r.request().method() === 'PATCH');
  await dialog.getByTestId('sc-reports-submit').click();
  const body = (await (await saved).json()) as { frequency: string; monthday: number; hour: number };
  expect(body).toMatchObject({ frequency: 'monthly', monthday: 15, hour: 9 });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toHaveAttribute('aria-current', 'true');

  // Cerrar y volver a abrir: el reporte sigue ahí (lo trae el servidor).
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await expect(page.getByTestId('sc-reports-row')).toHaveCount(1);

  // Vista previa: el email de hoy con la cuenta, sin mandar nada.
  // El formulario vuelve a empezar en semanal; el link sigue a lo elegido.
  await expect(page.getByTestId('sc-reports-preview')).toHaveAttribute('href', /frequency=weekly/);
  await page.getByTestId('sc-reports-frequency').selectOption('monthly');
  await expect(page.getByTestId('sc-reports-preview')).toHaveAttribute('href', /frequency=monthly/);
  await page.getByTestId('sc-reports-frequency').selectOption('weekly');
  const href = await page.getByTestId('sc-reports-preview').getAttribute('href');
  const preview = await page.request.get(href!);
  expect(preview.status()).toBe(200);
  expect(await preview.text()).toContain('Publicación del reporte e2e');

  // 390 px, claro y oscuro: el diálogo entra sin scroll horizontal.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('sc-reports')).toBeVisible();
  await noHorizontalScroll(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await noHorizontalScroll(page);
  await page.emulateMedia({ colorScheme: 'light' });

  // Frenar: la lista queda vacía.
  const stopped = page.waitForResponse((r) => r.url().includes('/api/social/reports?id=') && r.request().method() === 'DELETE');
  await page.getByTestId('sc-reports-stop').first().click();
  expect((await stopped).status()).toBe(200);
  await expect(page.getByTestId('sc-reports-empty')).toBeVisible();
  await page.getByTestId('sc-reports-close').click();
  await expect(page.getByTestId('sc-reports')).toBeHidden();
  expect(errors).toEqual([]);
});
