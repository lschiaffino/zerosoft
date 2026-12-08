import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Inbox, compartir y comentar con el equipo (components/inbox/ThreadTeam.tsx, lib/inbox/team.ts): la dueña de un hilo
 * de correo (Gmail de prueba) lo comparte desde la pestaña Equipo con una persona de su workspace; la persona lo ve en
 * Compartidos conmigo, lo lee y comenta; las @menciones avisan; dejar de compartir lo saca del todo. El menú de
 * compartir cierra con Esc y con un clic afuera. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral.
 * Con INBOX_TEAM_SHOTS=<carpeta> guarda capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.INBOX_TEAM_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

async function context(browser: Browser, email: string, width: number, theme?: 'light' | 'dark'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }, ...(theme ? [{ name: 'zs_theme', value: theme, url: baseURL }] : [])]);
  return ctx;
}

/** La dueña: persona nueva con su workspace y una cuenta de Gmail de prueba sincronizada. */
async function owner(browser: Browser, width: number) {
  const email = `team-owner-${uid()}@${uid()}.mail-e2e.test`;
  const ctx = await context(browser, email, width);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Olga Owner', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const page = await ctx.newPage();
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-gmail-card');
  await card.getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(card.getByRole('button', { name: 'Sync now' }).first()).toBeVisible({ timeout: 30_000 });
  await card.getByRole('button', { name: 'Sync now' }).first().click();
  await expect.poll(async () => Number((await sql("SELECT COUNT(*) AS n FROM inbox_threads t JOIN users u ON u.id = t.owner_id WHERE u.email = ? AND t.channel = 'gmail'", [email]))[0].n), { timeout: 30_000 }).toBeGreaterThan(0);
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [id]))[0].id);
  const thread = String((await sql("SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'gmail' ORDER BY last_message_at DESC, id LIMIT 1", [id]))[0].id);
  return { ctx, page, email, id, team, thread };
}

/** Una persona del workspace de la dueña (miembro, con el workspace activo). */
async function teammate(browser: Browser, team: string, width: number) {
  const email = `team-mate-${uid()}@${uid()}.mail-e2e.test`;
  const ctx = await context(browser, email, width);
  const first = await ctx.newPage();
  await first.goto('/en/app', { waitUntil: 'networkidle' });
  await first.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Bruno Mate' WHERE id = ?", [id]);
  await sql("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'member')", [team, id]);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [team, id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, email, id };
}

/** Abre el hilo de la dueña y su pestaña Equipo (desde el botón de la cabecera). */
async function openTeamTab(page: Page, threadId: string) {
  await page.goto(`/en/app/inbox?t=${encodeURIComponent(threadId)}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('email-person-panel');
  const team = panel.getByTestId('inbox-team');
  // Hasta que la página hidrata, el botón todavía no hace nada: se reintenta.
  await expect(async () => {
    if (!(await team.isVisible())) await page.getByTestId('inbox-team-open').click({ timeout: 3_000 });
    await expect(team).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  await expect(panel.locator('[role="tab"][data-details-tab="team"]')).toHaveAttribute('aria-selected', 'true');
  await expect(team).toHaveAttribute('data-role', 'owner');
  return team;
}

const noticeCount = async (userId: string, threadId: string, type?: string) =>
  Number(
    (await sql(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_type = 'inbox_thread' AND source_id = ?${type ? ' AND type = ?' : ''}`, type ? [userId, threadId, type] : [userId, threadId]))[0].n,
  );

test('compartir un hilo, comentarlo con @menciones y dejar de compartir', async ({ browser }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 1280);
  const b = await teammate(browser, a.team, 1280);
  try {
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    await expect(team.getByTestId('inbox-team-person')).toHaveCount(0);

    // El menú de compartir: Esc y un clic afuera lo cierran.
    const share = team.getByTestId('inbox-team-share');
    const menu = team.getByTestId('inbox-team-candidates');
    await share.click();
    await expect(menu).toBeVisible();
    await expect(share).toHaveAttribute('aria-expanded', 'true');
    await a.page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await share.click();
    await expect(menu).toBeVisible();
    // Afuera de verdad: el nombre de la cabecera del panel (el menú tapa la lista de personas).
    await a.page.getByTestId('email-person-panel').getByTestId('person-name').click();
    await expect(menu).toBeHidden();

    // Compartir con la persona del workspace.
    await share.click();
    await menu.locator(`[data-testid="inbox-team-candidate"][data-user="${b.id}"]`).click();
    await expect(team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`)).toBeVisible();
    await expect.poll(() => noticeCount(b.id, a.thread, 'comment')).toBe(1);

    // Comentario con @mención elegida del autocompletado (teclado).
    const input = team.getByTestId('inbox-team-input');
    await input.click();
    await input.pressSequentially('@Bru');
    await expect(team.getByTestId('inbox-team-suggest')).toBeVisible();
    await a.page.keyboard.press('Enter');
    await expect(team.getByTestId('inbox-team-suggest')).toHaveCount(0);
    await input.pressSequentially('can you check the dates?');
    await a.page.keyboard.press('ControlOrMeta+Enter');
    await expect(team.getByTestId('inbox-team-comment')).toHaveCount(1);
    await expect(team.getByTestId('inbox-team-comment').locator('.ib-team-mention')).toHaveCount(1);
    await expect(input).toHaveValue('');
    await expect.poll(() => noticeCount(b.id, a.thread, 'mention')).toBe(1);
    // El comentario no es un mensaje del hilo: nada sale al cliente.
    expect(Number((await sql("SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND body LIKE '%check the dates%'", [a.thread]))[0].n)).toBe(0);

    // La persona lo ve en Compartidos conmigo, lo lee y comenta.
    const bp = await b.ctx.newPage();
    const bErrors = watchErrors(bp);
    const res = await bp.goto('/en/app/inbox/shared', { waitUntil: 'networkidle' });
    expect(res?.status()).toBe(200);
    const rows = bp.getByTestId('inbox-shared-row');
    await expect(rows).toHaveCount(1);
    await rows.first().click();
    await expect(bp).toHaveURL(new RegExp(`/app/inbox/shared/${a.thread}$`));
    const thread = bp.getByTestId('inbox-shared-thread');
    await expect(thread).toBeVisible();
    expect(await thread.getByTestId('inbox-shared-message').count()).toBeGreaterThan(0);
    const theirs = thread.getByTestId('inbox-team');
    await expect(theirs).toHaveAttribute('data-role', 'shared');
    await expect(theirs.getByTestId('inbox-team-share')).toHaveCount(0);
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(1);
    await theirs.getByTestId('inbox-team-input').fill('Dates look fine');
    await theirs.getByTestId('inbox-team-send').click();
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(2);
    await expect.poll(() => noticeCount(a.id, a.thread, 'comment')).toBe(1);

    // La dueña deja de compartir: confirma y la persona desaparece.
    await team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`).getByTestId('inbox-team-unshare').click();
    await a.page.getByTestId('confirm-dialog-confirm').click();
    await expect(team.getByTestId('inbox-team-person')).toHaveCount(0);
    await expect.poll(() => noticeCount(b.id, a.thread)).toBe(0);

    // Para la persona ya no está: ni en la lista ni por el link directo.
    await bp.goto('/en/app/inbox/shared', { waitUntil: 'networkidle' });
    await expect(bp.getByTestId('inbox-shared-row')).toHaveCount(0);
    await bp.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
    await expect(bp.getByTestId('inbox-shared').getByRole('alert')).toBeVisible();
    await expect(bp.getByTestId('inbox-shared-thread')).toHaveCount(0);
    // Sin la API tampoco: 404.
    expect((await b.ctx.request.get(`/api/inbox/team?view=${a.thread}`)).status()).toBe(404);

    expect(errors, errors.join('\n')).toEqual([]);
    expect(bErrors, bErrors.join('\n')).toEqual([]);
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});

test('en vivo: los comentarios del resto aparecen sin volver a abrir el hilo, y dejar de compartir lo saca', async ({ browser }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 1280);
  const b = await teammate(browser, a.team, 1280);
  try {
    const shared = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread: a.thread, userIds: [b.id] } });
    expect(shared.ok(), await shared.text()).toBe(true);
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    await expect(team.getByTestId('inbox-team-empty')).toBeVisible();

    // La persona abre el hilo compartido.
    const bp = await b.ctx.newPage();
    const bErrors = watchErrors(bp);
    await bp.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
    const theirs = bp.getByTestId('inbox-shared-thread').getByTestId('inbox-team');
    await expect(theirs).toHaveAttribute('data-role', 'shared');
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(0);

    // Comenta la persona: a la dueña le aparece solo, con el hilo abierto y sin recargar.
    await theirs.getByTestId('inbox-team-input').fill('Looks good to me');
    await theirs.getByTestId('inbox-team-send').click();
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(1);
    await expect(team.getByTestId('inbox-team-comment')).toHaveCount(1, { timeout: 30_000 });

    // Y al revés: lo que comenta la dueña le llega a la persona, y el contador de la lista se pone al día.
    await team.getByTestId('inbox-team-input').fill('Thanks, sending it');
    await team.getByTestId('inbox-team-send').click();
    await expect(team.getByTestId('inbox-team-comment')).toHaveCount(2);
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(2, { timeout: 30_000 });

    // Lo que se escribe a medias no se pierde con la relectura.
    await theirs.getByTestId('inbox-team-input').fill('half a thought');
    await expect(theirs.getByTestId('inbox-team-comment')).toHaveCount(2);

    // La dueña deja de compartir: a la persona se le va el hilo con un aviso, sin recargar.
    const off = await a.ctx.request.post('/api/inbox/team', { data: { op: 'unshare', thread: a.thread, userId: b.id } });
    expect(off.ok(), await off.text()).toBe(true);
    await expect(bp.getByTestId('inbox-shared-thread')).toHaveCount(0, { timeout: 30_000 });
    await expect(bp.getByTestId('inbox-shared-revoked')).toBeVisible();
    await expect(bp.getByTestId('inbox-shared-row')).toHaveCount(0);
    await expect(bp).toHaveURL(/\/app\/inbox\/shared$/);

    expect(errors, errors.join('\n')).toEqual([]);
    expect(bErrors, bErrors.join('\n')).toEqual([]);
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});

test('compartidos conmigo y la pestaña Equipo: 390, cinco aspectos, claro y oscuro', async ({ browser }) => {
  test.setTimeout(480_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 390);
  const b = await teammate(browser, a.team, 390);
  try {
    const shared = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread: a.thread, userIds: [b.id] } });
    expect(shared.ok(), await shared.text()).toBe(true);
    expect((await a.ctx.request.post('/api/inbox/team', { data: { op: 'comment', thread: a.thread, body: 'Context for the team' } })).status()).toBe(201);

    // La dueña a 390: el botón de la cabecera abre el panel entero en la pestaña Equipo.
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    await expect(team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`)).toBeVisible();
    await noSideScroll(a.page);
    const box = await a.page.getByTestId('email-person-panel').boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(391);
    await shot(a.page, 'team-owner-390');
    expect(errors, errors.join('\n')).toEqual([]);

    // La persona a 390: un panel por vez (lista, hilo y volver).
    const bp = await b.ctx.newPage();
    await bp.goto('/en/app/inbox/shared', { waitUntil: 'networkidle' });
    await bp.getByTestId('inbox-shared-row').first().click();
    await expect(bp.getByTestId('inbox-shared-thread')).toBeVisible();
    await expect(bp.getByTestId('inbox-shared-list')).toBeHidden();
    await noSideScroll(bp);
    await bp.getByTestId('inbox-shared-back').click();
    await expect(bp.getByTestId('inbox-shared-list')).toBeVisible();
    await bp.close();

    for (const look of LOOKS) {
      const set = await b.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      // Cada aspecto en claro y oscuro; los dos anchos se reparten entre los temas (sin duplicar 20 pasadas).
      for (const [theme, width] of [['light', 1280], ['dark', 390]] as const) {
        const ctx = await context(browser, b.email, width, theme);
        const page = await ctx.newPage();
        const pageErrors = watchErrors(page);
        await page.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const thread = page.getByTestId('inbox-shared-thread');
        await expect(thread).toBeVisible();
        await expect(thread.getByTestId('inbox-team-comment')).toHaveCount(1);
        await noSideScroll(page);
        await shot(page, `team-shared-${look}-${theme}-${width}`);
        expect(pageErrors, pageErrors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await b.ctx.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await a.ctx.close();
    await b.ctx.close();
  }
});
