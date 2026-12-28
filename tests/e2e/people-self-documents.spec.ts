import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: cada persona sube documentos a su propia ficha (pestaña Documentos).
 * Lo ven ella y HR; HR ve que lo subió la persona. La persona borra lo suyo
 * con confirmación y no puede subir a la ficha de otra persona.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const PDF = { name: 'certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% e2e\n', 'utf8') };

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una persona más en el workspace demo, con su propia sesión (cookie zs_e2e_as), como en people.spec.ts. */
async function member(browser: Browser, baseURL: string, name: string) {
  const demoTeam = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  const email = `ppl-selfdoc-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  const userId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = ? WHERE id = ?", [name, userId]);
  await sql('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)', [demoTeam, userId, 'member', '*']);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [demoTeam, userId]);
  expect((await ctx.request.post('/api/people/me')).ok()).toBe(true);
  const me = await ok<{ employeeId: string }>(ctx.request.get('/api/people/me'));
  return { ctx, page, userId, employeeId: me.employeeId };
}

test('una persona sube un documento a su ficha, HR lo ve y ella lo borra', async ({ page, browser, baseURL, request }) => {
  // HR (el usuario demo) abre People primero: crea la base y su workspace.
  await ok(request.get('/api/people/me'));
  const carla = await member(browser, baseURL!, `Carla Docs ${uid()}`);
  const errors: string[] = [];
  carla.page.on('pageerror', (err) => errors.push(err.message));

  await carla.page.goto(`/en/app/people/${carla.employeeId}?tab=documents`, { waitUntil: 'networkidle' });
  const upload = carla.page.getByTestId('people-doc-upload');
  await expect(upload).toBeVisible();
  await upload.click();
  const form = carla.page.getByTestId('people-doc-upload-form');
  await expect(form).toBeVisible();
  // Sin "quién lo ve" ni acuse: lo propio lo ven la persona y HR.
  await expect(form.locator('#doc-vis')).toHaveCount(0);
  await expect(form.locator('input[name="requiresAck"]')).toHaveCount(0);
  await expect(form.locator('#doc-kind option[value="policy"]')).toHaveCount(0);
  await form.locator('#doc-file').setInputFiles(PDF);
  await form.locator('#doc-title').fill('Medical certificate');
  const posted = carla.page.waitForResponse((r) => r.url().endsWith('/api/people/documents') && r.request().method() === 'POST');
  await form.locator('button[type="submit"]').click();
  expect((await posted).status()).toBe(201);
  await expect(form).toBeHidden();
  const list = carla.page.getByTestId('people-documents');
  await expect(list.locator('li')).toHaveCount(1);
  await expect(list.getByTestId('people-doc-delete')).toHaveCount(1);

  // HR ve el documento en la ficha de la persona.
  await page.goto(`/en/app/people/${carla.employeeId}?tab=documents`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('people-documents').locator('li')).toHaveCount(1);

  // No puede subir a la ficha de otra persona.
  const { employee: other } = await ok<{ employee: { id: string } }>(request.post('/api/people/employees', { data: { name: `Other Person ${uid()}` } }));
  const denied = await carla.ctx.request.post('/api/people/documents', { multipart: { file: PDF, employeeId: other.id, title: 'x' } });
  expect(denied.status()).toBe(403);

  // Borrar pide confirmación; Esc cancela, confirmar lo saca de la lista.
  await list.getByTestId('people-doc-delete').click();
  const confirm = carla.page.getByRole('alertdialog');
  await expect(confirm).toBeVisible();
  await carla.page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(list.locator('li')).toHaveCount(1);
  await list.getByTestId('people-doc-delete').click();
  const removed = carla.page.waitForResponse((r) => r.url().includes('/api/people/documents/') && r.request().method() === 'DELETE');
  await confirm.getByRole('button').last().click();
  expect((await removed).status()).toBe(200);
  await expect(carla.page.getByTestId('people-documents')).toHaveCount(0);
  expect(errors).toEqual([]);
  await carla.ctx.close();
});
