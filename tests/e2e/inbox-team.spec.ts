import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { syncGmail } from './helpers/inbox-gmail';
import { waLinkIp } from './helpers/wa-link';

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
  // Con next dev la primera sincronización compila sus rutas: más tiempo (CI usa el build).
  await syncGmail(page, process.env.E2E_DEV === '1' ? 120_000 : 30_000);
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

test('borrador del equipo: quien recibe lo deja, la dueña lo edita y lo manda desde su cuenta', async ({ browser }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 1280);
  const b = await teammate(browser, a.team, 1280);
  const tag = uid();
  try {
    const shared = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread: a.thread, userIds: [b.id] } });
    expect(shared.ok(), await shared.text()).toBe(true);

    // La persona escribe su borrador en el hilo compartido y lo guarda (Cmd+Enter).
    const bp = await b.ctx.newPage();
    const bErrors = watchErrors(bp);
    await bp.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
    const card = bp.getByTestId('inbox-shared-thread').getByTestId('inbox-team-draft');
    await expect(card).toHaveAttribute('data-saved', 'false');
    await expect(card.getByTestId('inbox-team-draft-save')).toBeDisabled();
    const input = card.getByTestId('inbox-team-draft-input');
    await input.fill(`Draft reply ${tag}`);
    await input.press('ControlOrMeta+Enter');
    await expect(card).toHaveAttribute('data-saved', 'true');
    await expect(card.getByTestId('inbox-team-draft-save')).toBeDisabled();
    await expect(input).toHaveValue(`Draft reply ${tag}`);
    // Nada salió al cliente; a la dueña le llegó un aviso.
    expect(Number((await sql('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND body LIKE ?', [a.thread, `%${tag}%`]))[0].n)).toBe(0);
    await expect.poll(() => noticeCount(a.id, a.thread, 'comment')).toBe(1);

    // La dueña lo ve en la pestaña Equipo, empieza a editarlo, Esc cancela, y lo manda editado.
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    const item = team.getByTestId('inbox-team-draft-item');
    await expect(item).toHaveCount(1);
    await item.getByTestId('inbox-team-draft-edit').click();
    const edit = item.getByTestId('inbox-team-draft-edit-input');
    await expect(edit).toBeFocused();
    await a.page.keyboard.press('Escape');
    await expect(edit).toHaveCount(0);
    await expect(team).toBeVisible();
    await item.getByTestId('inbox-team-draft-edit').click();
    await edit.fill(`Edited reply ${tag}`);
    await item.getByTestId('inbox-team-draft-send').click();
    await expect(team.getByTestId('inbox-team-drafts')).toHaveCount(0);
    const sent = team.getByTestId('inbox-team-sent-item');
    await expect(sent).toHaveCount(1);
    await expect(sent).toHaveAttribute('data-author', b.id);
    await expect(sent).toHaveAttribute('data-sent-by', a.id);
    // Salió desde la cuenta de la dueña, una sola vez y con su edición.
    await expect
      .poll(async () => Number((await sql('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND body LIKE ?', [a.thread, `%Edited reply ${tag}%`]))[0].n))
      .toBe(1);

    // A la persona se le vacía el borrador y ve lo enviado, en vivo.
    await expect(card).toHaveAttribute('data-saved', 'false', { timeout: 70_000 });
    await expect(bp.getByTestId('inbox-shared-thread').getByTestId('inbox-team-sent-item')).toHaveCount(1);
    await expect(input).toHaveValue('');

    expect(errors, errors.join('\n')).toEqual([]);
    expect(bErrors, bErrors.join('\n')).toEqual([]);
  } finally {
    await a.ctx.close();
    await b.ctx.close();
  }
});

test('puede responder: la dueña lo da al compartir, la persona responde desde su cuenta y apagarlo lo corta', async ({ browser }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 1280);
  const b = await teammate(browser, a.team, 1280);
  const tag = uid();
  try {
    // La dueña marca "puede responder" en el menú (no lo cierra) y comparte.
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    await team.getByTestId('inbox-team-share').click();
    const menu = team.getByTestId('inbox-team-candidates');
    const check = menu.getByTestId('inbox-team-can-reply-new');
    await expect(check).toHaveAttribute('aria-checked', 'false');
    await check.click();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect(menu).toBeVisible();
    await menu.locator(`[data-testid="inbox-team-candidate"][data-user="${b.id}"]`).click();
    const person = team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`);
    await expect(person.getByTestId('inbox-team-can-reply')).toBeChecked();

    // La persona responde desde el hilo compartido: sale por la cuenta de la dueña y aparece en el hilo.
    const bp = await b.ctx.newPage();
    const bErrors = watchErrors(bp);
    await bp.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
    const thread = bp.getByTestId('inbox-shared-thread');
    const card = thread.getByTestId('inbox-team-draft');
    await expect(card).toHaveAttribute('data-can-reply', 'true');
    await expect(card.getByTestId('inbox-team-reply-send')).toBeDisabled();
    await card.getByTestId('inbox-team-draft-input').fill(`Direct reply ${tag}`);
    const before = await thread.getByTestId('inbox-shared-message').count();
    await card.getByTestId('inbox-team-reply-send').click();
    await expect(card.getByTestId('inbox-team-draft-input')).toHaveValue('');
    await expect(thread.getByTestId('inbox-shared-message')).toHaveCount(before + 1);
    await expect(thread.getByTestId('inbox-team-sent-item')).toHaveCount(1);
    await expect(thread.getByTestId('inbox-team-sent-item')).toHaveAttribute('data-sent-by', b.id);
    await expect
      .poll(async () => Number((await sql('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND body LIKE ?', [a.thread, `%Direct reply ${tag}%`]))[0].n))
      .toBe(1);
    await expect.poll(() => noticeCount(a.id, a.thread, 'comment')).toBe(1);

    // La dueña lo apaga: a la persona se le va el botón (en vivo) y la API ya no deja mandar.
    await person.getByTestId('inbox-team-can-reply').uncheck();
    await expect(person.getByTestId('inbox-team-can-reply')).not.toBeChecked();
    await expect(card).toHaveAttribute('data-can-reply', 'false', { timeout: 70_000 });
    await expect(card.getByTestId('inbox-team-reply-send')).toHaveCount(0);
    const blocked = await b.ctx.request.post('/api/inbox/team', { data: { op: 'reply', thread: a.thread, body: `Blocked ${tag}` } });
    expect(blocked.status()).toBe(403);
    expect(Number((await sql('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND body LIKE ?', [a.thread, `%Blocked ${tag}%`]))[0].n)).toBe(0);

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
    // Con "puede responder": la casilla al lado de la persona y los dos botones del lado de quien recibe.
    const shared = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread: a.thread, userIds: [b.id], canReply: true } });
    expect(shared.ok(), await shared.text()).toBe(true);
    expect((await a.ctx.request.post('/api/inbox/team', { data: { op: 'comment', thread: a.thread, body: 'Context for the team' } })).status()).toBe(201);
    // Un borrador de respuesta de la persona: se ve en los dos lados, en cada aspecto.
    const draft = await b.ctx.request.post('/api/inbox/team', { data: { op: 'draft', thread: a.thread, body: 'Thanks for writing. We can renew for twelve months at the same price.' } });
    expect(draft.ok(), await draft.text()).toBe(true);

    // La dueña a 390: el botón de la cabecera abre el panel entero en la pestaña Equipo.
    const errors = watchErrors(a.page);
    const team = await openTeamTab(a.page, a.thread);
    await expect(team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`)).toBeVisible();
    await expect(team.locator(`[data-testid="inbox-team-person"][data-user="${b.id}"]`).getByTestId('inbox-team-can-reply')).toBeChecked();
    await expect(team.getByTestId('inbox-team-draft-item')).toHaveCount(1);
    await team.getByTestId('inbox-team-draft-edit').click();
    await expect(team.getByTestId('inbox-team-draft-edit-input')).toBeVisible();
    await noSideScroll(a.page);
    await shot(a.page, 'team-owner-draft-edit-390');
    await team.getByTestId('inbox-team-draft-edit-cancel').click();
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
        await expect(thread.getByTestId('inbox-team-draft')).toHaveAttribute('data-saved', 'true');
        await expect(thread.getByTestId('inbox-team-reply-send')).toBeVisible();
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

/** Un mensaje de WhatsApp con un archivo, como lo manda el gateway de prueba (el tipo sale del prefijo del id). */
function waMedia(chatId: string, phone: string, pid: string, kind: 'image' | 'voice' | 'document', sec: number) {
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: phone,
    senderName: 'Demo Client',
    providerMessageId: pid,
    body: kind === 'image' ? 'Photo of the issue' : '',
    media: {
      url: '',
      type: kind === 'image' ? 'image/png' : kind === 'voice' ? 'audio/ogg' : 'application/pdf',
      name: kind === 'document' ? 'report.pdf' : '',
      fetchRef: { providerMessageId: pid, chatId, fromMe: false },
      info: kind === 'image' ? { kind: 'image', width: 480, height: 320 } : kind === 'voice' ? { kind: 'voice', ptt: true, duration: 2 } : { kind: 'document', size: 2048 },
    },
    // Fecha fija del fixture: nada depende de la hora del día.
    timestamp: new Date(Date.UTC(2026, 0, 15, 12, 0, sec)).toISOString(),
  };
}

test('quien recibe el hilo ve las fotos, los audios, los documentos y el correo con formato; dejar de compartir los corta', async ({ browser }) => {
  test.setTimeout(480_000);
  test.slow(process.env.E2E_DEV === '1');
  const a = await owner(browser, 1280);
  const b = await teammate(browser, a.team, 1280);
  try {
    // Un chat de WhatsApp de la dueña con una foto, una nota de voz y un PDF (gateway de prueba).
    expect((await a.ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
    await expect
      .poll(async () => ((await (await a.ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 })
      .toBe('connected');
    const [acc] = await sql("SELECT id, webhook_secret FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp'", [a.id]);
    const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
    const chatId = `${phone}@s.whatsapp.net`;
    const tag = uid();
    const ids = { image: `img-${tag}`, voice: `aud-${tag}`, doc: `doc-${tag}` };
    const hook = await a.ctx.request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, {
      data: { events: [waMedia(chatId, phone, ids.image, 'image', 0), waMedia(chatId, phone, ids.voice, 'voice', 10), waMedia(chatId, phone, ids.doc, 'document', 20)] },
    });
    expect(hook.ok(), await hook.text()).toBe(true);
    const msg = async (ext: string) => String((await sql('SELECT id FROM inbox_messages WHERE owner_id = ? AND external_id = ?', [a.id, ext]))[0].id);
    const waThread = String((await sql('SELECT thread_id FROM inbox_messages WHERE owner_id = ? AND external_id = ?', [a.id, ids.image]))[0].thread_id);
    const photoId = await msg(ids.image);

    // Antes de compartir, la persona no ve el archivo (404, sin decir si existe).
    expect((await b.ctx.request.get(`/api/inbox/media/${photoId}`)).status()).toBe(404);

    for (const thread of [waThread, a.thread]) {
      const r = await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread, userIds: [b.id] } });
      expect(r.ok(), await r.text()).toBe(true);
    }

    const bp = await b.ctx.newPage();
    const bErrors = watchErrors(bp);
    await bp.goto(`/en/app/inbox/shared/${waThread}`, { waitUntil: 'networkidle' });
    const thread = bp.getByTestId('inbox-shared-thread');
    await expect(thread).toBeVisible();
    // La foto se dibuja de verdad (el archivo llegó), la nota de voz suena y el PDF es una tarjeta.
    const photo = thread.locator('[data-testid="inbox-shared-media"][data-kind="image"] img:not(.wa-thumb)');
    await expect(photo).toHaveCount(1);
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)), { timeout: 30_000 }).toBeGreaterThan(0);
    const voice = thread.locator('[data-testid="inbox-shared-media"][data-kind="audio"]').getByTestId('wa-voice');
    await expect(voice).toBeVisible();
    await voice.getByTestId('wa-voice-play').click();
    await expect.poll(() => voice.locator('audio').evaluate((el: HTMLAudioElement) => el.currentTime > 0 || el.ended), { timeout: 30_000 }).toBe(true);
    await expect(thread.locator('[data-testid="inbox-shared-media"][data-kind="document"]')).toBeVisible();
    await shot(thread, 'team-shared-media-wa-1280');

    // El correo: los adjuntos se bajan; uno grande no abre la cuenta de la dueña.
    await bp.goto(`/en/app/inbox/shared/${a.thread}`, { waitUntil: 'networkidle' });
    const mail = bp.getByTestId('inbox-shared-thread');
    const atts = mail.getByTestId('inbox-shared-attachments');
    await expect(atts.locator('li')).toHaveCount(2);
    await expect(atts.getByTestId('inbox-shared-attachment')).toHaveCount(1);
    const download = bp.waitForEvent('download');
    await atts.getByTestId('inbox-shared-attachment').click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
    await shot(mail, 'team-shared-media-mail-1280');

    // El correo con formato (otro hilo de la dueña): en su marco aislado.
    const [html] = await sql("SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = 'fake-t2'", [a.id]);
    expect((await a.ctx.request.post('/api/inbox/team', { data: { op: 'share', thread: String(html.id), userIds: [b.id] } })).ok()).toBe(true);
    await bp.goto(`/en/app/inbox/shared/${String(html.id)}`, { waitUntil: 'networkidle' });
    const frame = bp.getByTestId('inbox-shared-html');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    await expect(bp.frameLocator('[data-testid="inbox-shared-html"]').locator('h1')).toBeVisible();
    await shot(bp.getByTestId('inbox-shared-thread'), 'team-shared-media-html-1280');

    // 390 y los cinco aspectos, claro y oscuro: el chat con sus archivos, sin scroll lateral.
    for (const look of LOOKS) {
      const set = await b.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const [theme, width] of [['light', 390], ['dark', 390], ['dark', 1280]] as const) {
        if (width === 1280 && look !== 'current') continue;
        const ctx = await context(browser, b.email, width, theme);
        const page = await ctx.newPage();
        const pageErrors = watchErrors(page);
        await page.goto(`/en/app/inbox/shared/${waThread}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const t = page.getByTestId('inbox-shared-thread');
        await expect(t.getByTestId('inbox-shared-media')).toHaveCount(3);
        const img = t.locator('[data-kind="image"] img:not(.wa-thumb)');
        await expect.poll(() => img.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0)), { timeout: 30_000 }).toBeGreaterThan(0);
        await noSideScroll(page);
        await shot(page, `team-shared-media-${look}-${theme}-${width}`);
        expect(pageErrors, pageErrors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }

    // Dejar de compartir corta los archivos también, en el próximo pedido.
    const off = await a.ctx.request.post('/api/inbox/team', { data: { op: 'unshare', thread: waThread, userId: b.id } });
    expect(off.ok(), await off.text()).toBe(true);
    expect((await b.ctx.request.get(`/api/inbox/media/${photoId}`)).status()).toBe(404);
    expect((await b.ctx.request.get(`/api/inbox/media/${await msg(ids.doc)}`)).status()).toBe(404);
    // La dueña los sigue viendo.
    expect((await a.ctx.request.get(`/api/inbox/media/${photoId}`)).status()).toBe(200);
    expect(bErrors, bErrors.join('\n')).toEqual([]);
  } finally {
    await b.ctx.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await a.ctx.close();
    await b.ctx.close();
  }
});
