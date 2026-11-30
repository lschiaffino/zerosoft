import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Tour guiado del CRM (lib/tours/crm.ts, components/tour/TourHost.tsx) con
 * personas nuevas (cookie zs_e2e_as, un dominio de mail propio cada una): se
 * abre solo en el resumen la primera vez después del onboarding, va y vuelve,
 * Enter avanza. El clic en el grupo de registros del lateral lleva a la lista
 * (vistas y filtros), Deals lleva al tablero y abrir un deal abre la vista
 * previa. Equipo ve compartir vistas; sin saber si es equipo, lo pregunta.
 * Esc sale, "No mostrar más tours" lo apaga (y Ajustes › Apariencia lo
 * prende), el menú de la cuenta lo reabre desde otra sección, y en el
 * teléfono (sin lateral) el nombre abre la ficha y la tarjeta va pegada abajo
 * o arriba sin tapar ni scroll lateral en los cinco aspectos.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
/** Capturas para la revisión visual a mano (opcional): CRM_TOUR_SHOTS=<carpeta>. */
const SHOTS = process.env.CRM_TOUR_SHOTS;
const shot = async (p: Page, name: string) => {
  if (!SHOTS) return;
  // Que el resaltado y la tarjeta terminen de moverse.
  await p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  await p.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

interface Person {
  ctx: BrowserContext;
  p: Page;
}

async function person(
  browser: Browser,
  opts: { mode?: 'personal' | 'team'; unknownMode?: boolean; width?: number; scheme?: 'light' | 'dark'; look?: string; records?: boolean } = {},
): Promise<Person> {
  const baseURL = test.info().project.use.baseURL as string;
  const width = opts.width ?? 1280;
  const phone = width < 500;
  const ctx = await browser.newContext({
    baseURL,
    viewport: { width, height: phone ? 844 : 900 },
    colorScheme: opts.scheme ?? 'light',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  const domain = `${uid()}.crm-tour-e2e.test`;
  const email = `tour-${uid()}@${domain}`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: opts.mode ?? 'personal', name: 'Tour', locale: 'en', apps: ['crm'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  if (opts.records) {
    const contact = await ctx.request.post('/api/crm/contacts', { data: { firstName: 'Tour', lastName: uid(), email: `lead-${uid()}@${domain}` } });
    expect(contact.ok(), await contact.text()).toBe(true);
    // Un workspace nuevo no trae pipeline: uno propio con una etapa.
    const created = await ctx.request.post('/api/crm/pipelines', { data: { name: `Tour ${uid()}` } });
    expect(created.ok(), await created.text()).toBe(true);
    const pipeId = ((await created.json()) as { id: string }).id;
    const addStage = await ctx.request.post(`/api/crm/pipelines/${pipeId}/stages`, { data: { name: 'Intro' } });
    expect(addStage.ok(), await addStage.text()).toBe(true);
    const pipes = (await (await ctx.request.get('/api/crm/pipelines')).json()) as { rows: Array<{ id: string; stages: Array<{ id: string; is_won: number; is_lost: number }> }> };
    const pipe = pipes.rows.find((r) => r.id === pipeId)!;
    const stage = pipe.stages.find((s) => !s.is_won && !s.is_lost)!;
    const deal = await ctx.request.post('/api/crm/deals', { data: { name: `Tour deal ${uid()}`, pipelineId: pipe.id, stageId: stage.id, amount: 1200 } });
    expect(deal.ok(), await deal.text()).toBe(true);
  }
  const [row] = await sql('SELECT id FROM users WHERE email = ?', [email]);
  // Un workspace de antes del modo: no dice si es equipo.
  if (opts.unknownMode) await sql('UPDATE teams SET use_mode = NULL WHERE owner_id = ?', [String(row.id)]);
  if (opts.look) {
    await sql('UPDATE users SET ui_look = ? WHERE id = ?', [opts.look, String(row.id)]);
    await ctx.addCookies([{ name: 'zs_look', value: opts.look, url: baseURL }]);
  }
  return { ctx, p: await ctx.newPage() };
}

const tour = (p: Page) => p.getByRole('dialog').filter({ has: p.getByTestId('tour-count') });
const stepIs = async (p: Page, id: string) => expect(p.getByTestId('tour')).toHaveAttribute('data-tour-step', id, { timeout: 15_000 });
const anchor = (p: Page, name: string) => p.locator(`[data-tour="${name}"]`).filter({ visible: true }).first();
/** Contactos dentro del grupo de registros del lateral (por su ruta, no por el texto). */
const sideContacts = (p: Page) => p.locator('[data-tour="crm-records"] a[href$="/app/crm/contacts"]');

async function tours(p: Page) {
  return ((await (await p.request.get('/api/tours')).json()) as { tours: { off?: boolean; audience?: string; seen?: Record<string, { status: string; step?: string }> } }).tours;
}

async function noHorizontalScroll(p: Page, label: string) {
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, label).toBeLessThanOrEqual(0);
}

/** La tarjeta no tapa el elemento resaltado y entra en la ventana (después de que la página termina de desplazarse). */
async function cardBesideTarget(p: Page, target: string, label: string) {
  await expect(async () => checkCardBeside(p, target, label)).toPass({ timeout: 5_000 });
}

async function checkCardBeside(p: Page, target: string, label: string) {
  const card = await p.getByTestId('tour').boundingBox();
  const el = await anchor(p, target).boundingBox();
  const vp = p.viewportSize()!;
  expect(card, label).not.toBeNull();
  expect(el, label).not.toBeNull();
  expect(card!.x, label).toBeGreaterThanOrEqual(0);
  expect(card!.x + card!.width, label).toBeLessThanOrEqual(vp.width);
  expect(card!.y, label).toBeGreaterThanOrEqual(0);
  expect(card!.y + card!.height, label).toBeLessThanOrEqual(vp.height);
  const top = Math.max(el!.y, 0);
  const bottom = Math.min(el!.y + el!.height, vp.height);
  const apart = card!.x >= el!.x + el!.width || card!.x + card!.width <= el!.x || card!.y >= bottom || card!.y + card!.height <= top;
  expect(apart, label).toBe(true);
}

/** El resaltado envuelve al elemento señalado (con su margen) y no a otra cosa. */
async function highlightWraps(p: Page, target: string, label: string) {
  await expect(async () => {
    const hole = await p.getByTestId('tour-layer').locator('.zs-tour-spot').boundingBox();
    const el = await anchor(p, target).boundingBox();
    const vp = p.viewportSize()!;
    expect(hole, label).not.toBeNull();
    expect(el, label).not.toBeNull();
    // Recortado a la ventana, como el motor.
    const top = Math.max(el!.y, 0);
    const bottom = Math.min(el!.y + el!.height, vp.height);
    expect(hole!.x, label).toBeLessThanOrEqual(el!.x + 1);
    expect(hole!.y, label).toBeLessThanOrEqual(top + 1);
    expect(hole!.x + hole!.width, label).toBeGreaterThanOrEqual(Math.min(el!.x + el!.width, vp.width) - 1);
    expect(hole!.y + hole!.height, label).toBeGreaterThanOrEqual(bottom - 1);
    expect(hole!.width - Math.min(el!.width, vp.width), label).toBeLessThanOrEqual(16);
    // Y se ve de verdad: arriba y abajo del elemento está él, no lo que lo tapa
    // (un ítem cortado por el scroll del lateral queda debajo de la cuenta o del botón Nuevo).
    const seen = await anchor(p, target).evaluate((node) => {
      const r = node.getBoundingClientRect();
      const x = r.left + Math.min(r.width / 2, 40);
      const ys = [Math.max(r.top, 0) + 3, Math.min(r.bottom, window.innerHeight) - 3];
      return ys.every((y) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && node.contains(hit);
      });
    });
    expect(seen, `${label}: a la vista`).toBe(true);
  }).toPass({ timeout: 5_000 });
}

/**
 * Abre la ruta y espera el tour. Solo para las capturas a mano: con `next dev`
 * compilar una ruta nueva recarga la página al cargar (Fast Refresh) y el
 * tour puede no llegar a abrirse; una recarga lo abre (todavía no se guardó nada).
 * Antes compila las páginas del recorrido: si una tarda más que la espera del
 * motor después de un clic (8 s), el tour saltea sus pasos.
 */
async function openForShots(p: Page, path: string) {
  const warm = await p.context().newPage();
  for (const url of ['/en/app/crm/contacts', '/en/app/crm/deals']) await warm.goto(url, { waitUntil: 'networkidle' });
  await warm.close();
  await p.goto(path, { waitUntil: 'networkidle' });
  if (await p.getByTestId('tour').waitFor({ timeout: 20_000 }).then(() => true, () => false)) return;
  await p.reload({ waitUntil: 'networkidle' });
}

/**
 * Solo para las capturas a mano: después del clic de un paso "usá esto", con
 * `next dev` la página nueva puede tardar más que la espera del motor y el
 * tour saltea el paso siguiente. Cuando el elemento ya está, Atrás y
 * Siguiente lo encuentran.
 */
async function landOn(p: Page, from: string, id: string, target: string) {
  await expect(anchor(p, target)).toBeVisible({ timeout: 60_000 });
  await expect(tour(p)).toBeVisible();
  await expect(p.getByTestId('tour')).not.toHaveAttribute('data-tour-step', from, { timeout: 30_000 });
  if ((await p.getByTestId('tour').getAttribute('data-tour-step')) === id) return;
  await p.getByTestId('tour-back').click();
  await stepIs(p, from);
  await p.getByTestId('tour-skip').or(p.getByTestId('tour-next')).first().click();
}

/** Clic en la tarjeta del deal fuera del nombre (el nombre abre la ficha; la tarjeta, la vista previa). */
async function clickDealCard(p: Page) {
  const card = anchor(p, 'crm-deal-card');
  const box = (await card.boundingBox())!;
  await card.click({ position: { x: 4, y: Math.min(box.height - 4, 4) } });
}

test('se abre solo en el resumen, va y vuelve, lista, tablero y vista previa; termina y se reabre desde el menú', async ({ browser }) => {
  test.setTimeout(240_000);
  const { ctx, p } = await person(browser, { records: true });
  try {
    await p.goto('/en/app/crm', { waitUntil: 'networkidle' });
    await expect(tour(p)).toBeVisible({ timeout: 20_000 });
    await stepIs(p, 'intro');
    // Persona sola por el onboarding: no pregunta.
    await expect(p.getByTestId('tour-solo')).toHaveCount(0);
    await expect(p.getByTestId('tour-next')).toBeFocused();
    await expect(p.getByTestId('tour-back')).toHaveCount(0);
    await p.getByTestId('tour-next').click();
    await stepIs(p, 'records');
    // Un paso "usá esto": sin Siguiente, con Saltear paso.
    await expect(p.getByTestId('tour-next')).toHaveCount(0);
    await expect(p.getByTestId('tour-skip')).toBeVisible();
    await cardBesideTarget(p, 'crm-records', 'records');
    await highlightWraps(p, 'crm-records', 'records');
    await p.getByTestId('tour-back').click();
    await stepIs(p, 'intro');
    await expect(p.getByTestId('tour-next')).toBeFocused();
    await p.keyboard.press('Enter');
    await stepIs(p, 'records');
    await sideContacts(p).click();
    await p.waitForURL(/\/en\/app\/crm\/contacts$/);
    await expect(anchor(p, 'crm-record-name')).toBeVisible();
    await stepIs(p, 'views');
    await cardBesideTarget(p, 'crm-views', 'views');
    await highlightWraps(p, 'crm-views', 'views');
    await expect.poll(async () => (await tours(p)).seen?.crm).toMatchObject({ status: 'active', step: 'views' });
    for (const [id, target] of [
      ['filters', 'crm-filters'],
      ['dashboards', 'crm-dashboards'],
      ['settings', 'crm-settings'],
      ['deals', 'crm-deals'],
    ] as const) {
      await p.getByTestId('tour-next').click();
      await stepIs(p, id);
      await cardBesideTarget(p, target, id);
      await highlightWraps(p, target, id);
    }
    await anchor(p, 'crm-deals').click();
    await p.waitForURL(/\/en\/app\/crm\/deals(\?.*)?$/);
    await stepIs(p, 'board');
    await cardBesideTarget(p, 'crm-board-stage', 'board');
    await p.getByTestId('tour-next').click();
    await stepIs(p, 'openRecord');
    await cardBesideTarget(p, 'crm-deal-card', 'openRecord');
    await highlightWraps(p, 'crm-deal-card', 'openRecord');
    await clickDealCard(p);
    await expect(p.getByTestId('record-preview')).toBeVisible();
    await stepIs(p, 'preview');
    await cardBesideTarget(p, 'crm-preview', 'preview');
    await expect(p).toHaveURL(/\/en\/app\/crm\/deals(\?.*)?$/);
    await p.getByTestId('tour-next').click();
    await stepIs(p, 'done');
    await p.getByTestId('tour-next').click();
    await expect(tour(p)).toHaveCount(0);
    await expect(p.getByTestId('tour-layer')).toHaveCount(0);
    await expect.poll(async () => (await tours(p)).seen?.crm?.status).toBe('done');

    // Terminado: no vuelve a abrirse solo.
    await p.goto('/en/app/crm', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('workspace-switcher')).toBeVisible();
    await expect(tour(p)).toHaveCount(0);

    // Desde los ajustes, el menú de la cuenta lleva al resumen y lo abre ahí; Esc sale.
    await p.goto('/en/app/crm/settings', { waitUntil: 'networkidle' });
    await expect(tour(p)).toHaveCount(0);
    await p.getByTestId('workspace-switcher').click();
    await p.getByTestId('side-tour').click();
    await p.waitForURL(/\/en\/app\/crm$/);
    await stepIs(p, 'intro');
    await p.keyboard.press('Escape');
    await expect(tour(p)).toHaveCount(0);
    await expect.poll(async () => (await tours(p)).seen?.crm?.status).toBe('exited');
  } finally {
    await ctx.close();
  }
});

test('equipo: arranca en Contactos, compartir vistas; "No mostrar más tours" y volver a prenderlos', async ({ browser }) => {
  test.setTimeout(180_000);
  const { ctx, p } = await person(browser, { mode: 'team', scheme: 'dark', records: true });
  try {
    await p.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
    await expect(anchor(p, 'crm-record-name')).toBeVisible();
    await stepIs(p, 'intro');
    await expect(p.getByTestId('tour-team')).toHaveCount(0);
    await p.getByTestId('tour-next').click();
    await stepIs(p, 'records');
    await sideContacts(p).click();
    await stepIs(p, 'viewsTeam');
    await cardBesideTarget(p, 'crm-views', 'viewsTeam');
    await p.getByTestId('tour-off').click();
    await expect(tour(p)).toHaveCount(0);
    await expect.poll(async () => (await tours(p)).off).toBe(true);

    await p.goto('/en/app/settings/appearance', { waitUntil: 'networkidle' });
    await expect(p.getByTestId('appearance-tours-auto')).not.toBeChecked();
    await p.getByTestId('appearance-tours-reset').click();
    await expect(p.getByTestId('appearance-tours-auto')).toBeChecked();
    const after = await tours(p);
    expect(after.off).toBeFalsy();
    expect(after.seen?.crm).toBeUndefined();

    await p.goto('/en/app/crm/deals', { waitUntil: 'networkidle' });
    await stepIs(p, 'intro');
  } finally {
    await ctx.close();
  }
});

test('sin saber si es equipo, lo pregunta en el primer paso y lo guarda', async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, p } = await person(browser, { unknownMode: true });
  try {
    await p.goto('/en/app/crm', { waitUntil: 'networkidle' });
    await stepIs(p, 'intro');
    await expect(p.getByTestId('tour-solo')).toBeFocused();
    await p.getByTestId('tour-team').click();
    await stepIs(p, 'records');
    await expect.poll(async () => (await tours(p)).audience).toBe('team');
  } finally {
    await ctx.close();
  }
});

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

// Un test por aspecto y esquema: con `next dev` un reinicio del servidor tira uno solo.
for (const look of LOOKS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`escritorio, ${look} ${scheme} (capturas para la revisión a mano)`, async ({ browser }) => {
      test.skip(!SHOTS, 'solo con CRM_TOUR_SHOTS');
      test.setTimeout(300_000);
      const { ctx, p } = await person(browser, { scheme, look, records: true });
      const at = (id: string) => `${look} ${scheme} ${id}`;
      try {
        await openForShots(p, '/en/app/crm');
        await stepIs(p, 'intro');
        await shot(p, `desk-${look}-${scheme}-intro`);
        await p.getByTestId('tour-next').click();
        await stepIs(p, 'records');
        await cardBesideTarget(p, 'crm-records', at('records'));
        await highlightWraps(p, 'crm-records', at('records'));
        await shot(p, `desk-${look}-${scheme}-records`);
        await sideContacts(p).click();
        await p.waitForURL(/\/en\/app\/crm\/contacts$/);
        await expect(anchor(p, 'crm-record-name')).toBeVisible();
        await landOn(p, 'records', 'views', 'crm-views');
        for (const [id, target] of [
          ['views', 'crm-views'],
          ['filters', 'crm-filters'],
          ['dashboards', 'crm-dashboards'],
          ['settings', 'crm-settings'],
          ['deals', 'crm-deals'],
        ] as const) {
          if (id !== 'views') await p.getByTestId('tour-next').click();
          await stepIs(p, id);
          await cardBesideTarget(p, target, at(id));
          await highlightWraps(p, target, at(id));
          await noHorizontalScroll(p, at(id));
          await shot(p, `desk-${look}-${scheme}-${id}`);
        }
        await anchor(p, 'crm-deals').click();
        await p.waitForURL(/\/en\/app\/crm\/deals(\?.*)?$/);
        await landOn(p, 'deals', 'board', 'crm-board-stage');
        for (const [id, target] of [
          ['board', 'crm-board-stage'],
          ['openRecord', 'crm-deal-card'],
        ] as const) {
          if (id !== 'board') await p.getByTestId('tour-next').click();
          await stepIs(p, id);
          await cardBesideTarget(p, target, at(id));
          await highlightWraps(p, target, at(id));
          await noHorizontalScroll(p, at(id));
          await shot(p, `desk-${look}-${scheme}-${id}`);
        }
        await clickDealCard(p);
        await landOn(p, 'openRecord', 'preview', 'crm-preview');
        await stepIs(p, 'preview');
        await cardBesideTarget(p, 'crm-preview', at('preview'));
        await noHorizontalScroll(p, at('preview'));
        await shot(p, `desk-${look}-${scheme}-preview`);
        await p.getByTestId('tour-next').click();
        await stepIs(p, 'done');
        await shot(p, `desk-${look}-${scheme}-done`);
      } finally {
        await ctx.close();
      }
    });
  }
}

// En CI un esquema por aspecto, alternados; con capturas, los dos en cada uno.
const PHONE = SHOTS
  ? LOOKS.flatMap((look) => (['light', 'dark'] as const).map((scheme) => [look, scheme] as const))
  : LOOKS.map((look, i) => [look, i % 2 ? 'dark' : 'light'] as const);
for (const [look, scheme] of PHONE) {
  test(`teléfono, ${look} ${scheme}: sin lateral, el nombre abre la ficha; tarjeta pegada sin tapar ni scroll lateral`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { ctx, p } = await person(browser, { width: 390, scheme, look, records: true });
    try {
      if (SHOTS) await openForShots(p, '/en/app/crm/contacts');
      else await p.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
      await expect(anchor(p, 'crm-record-name')).toBeVisible();
      await stepIs(p, 'intro');
      await noHorizontalScroll(p, `${look} intro`);
      await shot(p, `phone-${look}-${scheme}-intro`);
      const check = async (id: string, target: string) => {
        await stepIs(p, id);
        const card = await p.getByTestId('tour').boundingBox();
        expect(card, look).not.toBeNull();
        expect(card!.x, look).toBeGreaterThanOrEqual(0);
        expect(card!.x + card!.width, look).toBeLessThanOrEqual(390);
        // Pegada abajo, o arriba si el elemento quedó en la mitad de abajo.
        expect(card!.y + card!.height >= 844 - 40 || card!.y <= 40, `${look} ${id}`).toBe(true);
        await cardBesideTarget(p, target, `${look} ${id}`);
        await noHorizontalScroll(p, `${look} ${id}`);
        await shot(p, `phone-${look}-${scheme}-${id}`);
      };
      // El lateral es un cajón: registros, paneles, ajustes y deals se saltean.
      await p.getByTestId('tour-next').click();
      await check('views', 'crm-views');
      await p.getByTestId('tour-next').click();
      await check('filters', 'crm-filters');
      await p.getByTestId('tour-next').click();
      await check('openRecord', 'crm-record-name');
      await anchor(p, 'crm-record-name').click();
      await p.waitForURL(/\/en\/app\/crm\/contacts\/[^/?]+(\?.*)?$/);
      if (SHOTS) await landOn(p, 'openRecord', 'preview', 'crm-record-props-tab');
      // En la ficha angosta las propiedades van en su pestaña: el paso la señala.
      await check('preview', 'crm-record-props-tab');
      await p.getByTestId('tour-next').click();
      await stepIs(p, 'done');
      await noHorizontalScroll(p, `${look} done`);
      await shot(p, `phone-${look}-${scheme}-done`);
    } finally {
      await ctx.close();
    }
  });
}
