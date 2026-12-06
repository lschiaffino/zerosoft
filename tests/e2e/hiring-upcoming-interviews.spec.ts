import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Hiring: el inicio muestra las próximas entrevistas reservadas (lib/hiring/interviews.ts upcomingInterviews), con
 * el candidato, el puesto y el link de la llamada. La reserva se arma en la base como la dejaría Cal: la invitación
 * abierta y la reserva del candidato, que el inicio toma al cargar. Se ve bien claro a 1280 y oscuro a 390, sin
 * scroll de costado.
 */

test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Puesto, candidato y una invitación de entrevista que el candidato ya reservó en Cal (todavía sin sincronizar). */
async function bookedInterview(request: APIRequestContext) {
  const job = await request.post('/api/hiring/jobs', { data: { title: `Upcoming ${uid()}`, description: 'x' } });
  expect(job.ok(), await job.text()).toBe(true);
  const { job: j, stages } = (await job.json()) as { job: { id: string; title: string }; stages: Array<{ id: string; kind: string }> };
  const name = `Upcoming cand ${uid()}`;
  const email = `up-${uid()}@example.com`;
  const added = await request.post('/api/hiring/applications', { data: { jobId: j.id, name, email } });
  expect(added.ok(), await added.text()).toBe(true);
  const { applicationId } = (await added.json()) as { applicationId: string };
  const [{ workspace_id: ws }] = await sql('SELECT workspace_id FROM hiring_jobs WHERE id = ?', [j.id]);
  const stage = stages.find((s) => s.kind === 'interview') ?? stages[1];
  const etId = `evt_e2e_${uid()}`;
  // Tres días adelante: el demo es compartido y una reunión de Cal que empieza en minutos dispara el aviso global de
  // Voice ("Take notes", components/voice/MeetingReminders.tsx) en las pantallas que auditan otros specs.
  const startsAt = new Date(Date.now() + 3 * DAY).toISOString();
  const endsAt = new Date(Date.now() + 3 * DAY + 45 * MIN).toISOString();
  await sql("INSERT INTO calendar_event_types (id, user_id, slug, title, duration_min, kind) VALUES (?, ?, ?, 'Interview', 45, 'hiring')", [etId, String(ws), `hiv-${uid()}`]);
  await sql("INSERT INTO calendar_bookings (id, event_type_id, invitee_email, invitee_name, starts_at, ends_at, status, meeting_url) VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?)", [
    `bk_e2e_${uid()}`,
    etId,
    email,
    name,
    startsAt,
    endsAt,
    'https://meet.example.com/e2e',
  ]);
  const interviewId = `hiv_e2e_${uid()}`;
  await sql("INSERT INTO hiring_interviews (id, application_id, stage_id, event_type_id, status, created_at) VALUES (?, ?, ?, ?, 'invited', ?)", [
    interviewId,
    applicationId,
    stage.id,
    etId,
    new Date().toISOString(),
  ]);
  return { interviewId, applicationId, jobTitle: j.title, name };
}

async function openOverview(page: Page) {
  await page.goto('/en/app/hiring', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('hiring-upcoming')).toBeVisible();
}

test('Hiring: la entrevista reservada aparece en el inicio con el link de la llamada y lleva al candidato', async ({ page, request }) => {
  test.setTimeout(120_000);
  const iv = await bookedInterview(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openOverview(page);
  const item = page.locator(`[data-testid="hiring-upcoming-item"][data-interview="${iv.interviewId}"]`);
  await expect(item).toHaveCount(1);
  await expect(item.locator('time')).toHaveAttribute('datetime', /T/);
  await expect(item.getByTestId('hiring-upcoming-join')).toHaveAttribute('href', 'https://meet.example.com/e2e');
  // La reserva quedó sincronizada en la entrevista.
  const [row] = await sql('SELECT status, booking_id FROM hiring_interviews WHERE id = ?', [iv.interviewId]);
  expect(row.status).toBe('scheduled');
  expect(row.booking_id).toBeTruthy();

  // Desde el teclado: Tab llega al candidato y Enter abre su perfil.
  const link = item.getByRole('link', { name: iv.name });
  await link.focus();
  await expect(link).toBeFocused();
  await link.press('Enter');
  await page.waitForURL(new RegExp(`/app/hiring/candidates/.+app=${iv.applicationId}`));

  // Rechazada, la entrevista sale del inicio.
  const rejected = await request.patch(`/api/hiring/applications/${iv.applicationId}`, { data: { action: 'reject', reason: '' } });
  expect(rejected.ok(), await rejected.text()).toBe(true);
  await openOverview(page);
  await expect(page.locator(`[data-testid="hiring-upcoming-item"][data-interview="${iv.interviewId}"]`)).toHaveCount(0);
});

test('Hiring: las próximas entrevistas, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(120_000);
  const iv = await bookedInterview(request);
  for (const [theme, width] of [
    ['light', 1280],
    ['dark', 390],
  ] as const) {
    const context = await browser.newContext({ baseURL });
    await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await openOverview(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const item = page.locator(`[data-testid="hiring-upcoming-item"][data-interview="${iv.interviewId}"]`);
    await expect(item).toHaveCount(1);
    const [row, join] = await Promise.all([item.boundingBox(), item.getByTestId('hiring-upcoming-join').boundingBox()]);
    expect(join!.x + join!.width).toBeLessThanOrEqual(row!.x + row!.width + 0.5);
    expect(row!.x + row!.width).toBeLessThanOrEqual(width);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await info.attach(`hiring-upcoming-${theme}-${width}`, { body: await page.getByTestId('hiring-upcoming').screenshot(), contentType: 'image/png' });
    expect(errors).toEqual([]);
    await context.close();
  }
});
