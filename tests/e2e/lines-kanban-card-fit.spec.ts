import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * El kanban de la bandeja de Lines mide lo que tiene adentro: una tarjeta sin etiquetas no deja una franja vacía
 * abajo, y pasar el mouse (que muestra "Mover a…" encima de la tarjeta) no le cambia el alto ni corre nada. A 390 el
 * resumen "Hoy" va en una línea que se abre, y el tablero se ve apenas se entra. Casos de borde: muchas etiquetas, un
 * nombre muy largo, una columna vacía y una con muchas tarjetas. En los cinco aspectos, claro y oscuro, a 1280 y a
 * 390. Cuenta propia, datos inventados. Con KF_SHOTS=<carpeta> guarda capturas para la pasada visual.
 */

test.describe.configure({ timeout: 1_200_000 });

ownWorkspace('lines-kanban-fit');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function shot(page: Page, name: string) {
  if (process.env.KF_SHOTS) await page.screenshot({ path: `${process.env.KF_SHOTS}/${name}.png` });
}

async function inbound(request: APIRequestContext, path: string, name: string) {
  const who = phone();
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: name, providerMessageId: `kf-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/**
 * Cuánto sobra abajo de la tarjeta: del borde de abajo del último texto o dibujo (avatar, etiqueta) al borde de la
 * tarjeta, menos el relleno del enlace y el borde. Una fila vacía con alto mínimo cuenta como sobrante.
 */
const slack = (card: Locator) =>
  card.evaluate((li) => {
    const link = li.querySelector('a')!;
    let bottom = -Infinity;
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) {
        if (!n.textContent?.trim()) return;
        const r = document.createRange();
        r.selectNodeContents(n);
        bottom = Math.max(bottom, r.getBoundingClientRect().bottom);
        return;
      }
      if (!(n instanceof Element)) return;
      const box = n.getBoundingClientRect();
      if (n.childNodes.length === 0 || n instanceof SVGElement || n instanceof HTMLImageElement) {
        if (box.width > 0 && box.height > 0) bottom = Math.max(bottom, box.bottom);
        return;
      }
      n.childNodes.forEach(walk);
    };
    walk(link);
    const pad = parseFloat(getComputedStyle(link).paddingBottom) + parseFloat(getComputedStyle(li).borderBottomWidth);
    return li.getBoundingClientRect().bottom - bottom - pad;
  });

const rect = (el: Locator) => el.evaluate((n) => n.getBoundingClientRect().toJSON() as { top: number; bottom: number; left: number; right: number; height: number });

test('Lines: las tarjetas del kanban miden lo que tienen, el hover no corre nada y a 390 el tablero se ve enseguida', async ({ page, request, context, baseURL }) => {
  const tag = uid();
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `KF ${tag}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const hook = new URL(webhookUrl).pathname;
  // Doce chats: uno simple, uno con muchas etiquetas, uno con un nombre muy largo y nueve de relleno (una columna larga).
  const longName = `Un nombre de contacto muy largo que no entra en la tarjeta del tablero ${tag}`;
  for (let i = 0; i < 12; i++) await inbound(request, hook, i === 0 ? `Simple ${tag}` : i === 1 ? `Etiquetas ${tag}` : i === 2 ? longName : `Relleno ${i} ${tag}`);
  let chats: string[] = [];
  await expect
    .poll(async () => {
      chats = (await sql('SELECT id FROM groups_chats WHERE number_id = ? ORDER BY created_at, id', [numberId])).map((r) => String(r.id));
      return chats.length;
    })
    .toBe(12);
  const byName = async (name: string) => String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND name = ?', [numberId, name]))[0]?.id ?? '');
  const plainId = await byName(`Simple ${tag}`);
  const labeledId = await byName(`Etiquetas ${tag}`);
  const longId = await byName(longName);
  expect(plainId && labeledId && longId).toBeTruthy();
  // Leídos, sin esperar respuesta ni persona asignada: la tarjeta simple no tiene nada para la fila de abajo.
  await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = NULL, flagged_at = NULL, assigned_to = NULL WHERE number_id = ?', [numberId]);

  // Cinco etiquetas para una tarjeta.
  const labelIds: string[] = [];
  for (const [i, color] of ['blue', 'green', 'amber', 'red', 'purple'].entries()) {
    const res = await request.post('/api/groups/labels', { data: { name: `Etiqueta ${i + 1}`, color } });
    expect(res.ok(), await res.text()).toBe(true);
    labelIds.push(((await res.json()) as { id: string }).id);
  }
  expect((await request.patch(`/api/groups/chats/${labeledId}`, { data: { labelIds } })).ok()).toBe(true);

  // La tarjeta "Hoy" arranca apagada: se prende para ver que entra en el tablero.
  expect((await request.patch('/api/daily-brief', { data: { card: true } })).ok()).toBe(true);
  // El kanban prendido con dos etapas del equipo: una con la tarjeta de etiquetas y otra vacía.
  expect((await request.put('/api/groups/kanban', { data: { on: true, board: 'team' } })).ok()).toBe(true);
  const stage = async (name: string, color: string) => {
    const res = await request.post('/api/groups/kanban/stages', { data: { scope: 'team', name, color } });
    expect(res.status(), await res.text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  const doing = await stage(`En curso ${tag}`, 'blue');
  await stage(`Vacía ${tag}`, 'green');
  expect((await request.post('/api/groups/kanban/move', { data: { chatId: labeledId, board: 'team', column: doing } })).status()).toBe(200);
  await expect
    .poll(async () => {
      const body = (await (await request.get('/api/groups/kanban?board=team')).json().catch(() => null)) as { columns?: Array<{ cards: Array<{ id: string }> }> } | null;
      return (body?.columns ?? []).flatMap((c) => c.cards.map((x) => x.id)).filter((id) => chats.includes(id)).length;
    }, { timeout: 120_000 })
    .toBe(12);

  const card = (id: string) => page.locator(`[data-testid="kanban-card"][data-chat-id="${id}"]`);
  const openBoard = () =>
    expect(async () => {
      await page.goto('/en/app/lines/inbox');
      await expect(page.getByTestId('lines-kanban')).toBeVisible({ timeout: 45_000 });
      await expect(card(plainId)).toBeVisible({ timeout: 45_000 });
      await expect(page.getByTestId('daily-brief')).toBeVisible({ timeout: 45_000 });
    }).toPass({ timeout: 300_000 });

  const looks = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
  try {
    for (const size of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      const wide = size.width >= 1024;
      await page.setViewportSize(size);
      for (const look of looks) {
        // Con next dev el servidor se puede reiniciar a mitad de la corrida (memoria): se reintenta hasta que responde.
        await expect(async () => expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true)).toPass({ timeout: 180_000 });
        for (const theme of ['light', 'dark'] as const) {
          await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          const where = `${look}/${theme}/${size.width}`;
          await test.step(`kanban ${where}`, async () => {
            await openBoard();
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await page.mouse.move(size.width - 2, size.height - 2);

            // Sin franja vacía: la tarjeta simple y la del nombre largo terminan donde termina su contenido.
            for (const id of [plainId, longId]) expect(await slack(card(id)), `${where}: franja vacía abajo de la tarjeta`).toBeLessThanOrEqual(3);
            // El nombre largo se corta con puntos suspensivos sin agrandar la tarjeta.
            const name = card(longId).getByTestId('kanban-card-name');
            expect(await name.evaluate((n) => n.scrollWidth > n.clientWidth), `${where}: nombre largo cortado`).toBe(true);
            expect(await card(longId).evaluate((n) => n.scrollWidth <= n.clientWidth + 1), `${where}: tarjeta del nombre largo`).toBe(true);
            expect(await card(labeledId).evaluate((n) => n.scrollWidth <= n.clientWidth + 1), `${where}: tarjeta con etiquetas`).toBe(true);
            // Sin scroll lateral de la página.
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where}: scroll lateral`).toBeLessThanOrEqual(1);

            if (!wide) {
              // El resumen del día va en una línea y el tablero se ve sin bajar: la primera tarjeta entra en la pantalla.
              const brief = page.getByTestId('daily-brief');
              expect((await rect(brief)).height, `${where}: resumen compacto`).toBeLessThanOrEqual(64);
              const first = page.getByTestId('kanban-card').first();
              expect((await rect(first)).bottom, `${where}: primera tarjeta a la vista`).toBeLessThanOrEqual(size.height);
              await shot(page, `fit-${look}-${theme}-${size.width}`);
              // Se abre y se vuelve a cerrar.
              const toggle = page.getByTestId('daily-brief-toggle');
              await expect(toggle).toHaveAttribute('aria-expanded', 'false');
              await toggle.click();
              await expect(toggle).toHaveAttribute('aria-expanded', 'true');
              await expect(page.getByTestId('daily-brief-digest')).toBeVisible();
              if (look === 'current' || look === 'retro') await shot(page, `fit-${look}-${theme}-${size.width}-brief`);
              await toggle.click();
              await expect(toggle).toHaveAttribute('aria-expanded', 'false');
              await expect(page.getByTestId('daily-brief-digest')).toBeHidden();
              return;
            }
            // En escritorio el resumen se ve entero y sin el botón de abrir.
            await expect(page.getByTestId('daily-brief-toggle')).toBeHidden();
            await expect(page.getByTestId('daily-brief-digest')).toBeVisible();
            await shot(page, `fit-${look}-${theme}-${size.width}`);

            // El hover no cambia el alto ni corre el contenido; "Mover a…" aparece encima, sin tapar la hora.
            for (const id of [plainId, labeledId]) {
              const c = card(id);
              // La columna larga se desplaza por dentro: primero la tarjeta a la vista, después se mide.
              await c.scrollIntoViewIfNeeded();
              const before = await rect(c);
              const preview = await rect(c.getByTestId('kanban-card-preview'));
              await c.hover({ position: { x: 20, y: 10 } });
              const move = c.getByRole('button');
              await expect.poll(() => move.evaluate((n) => getComputedStyle(n.closest('[data-no-gesture]') ?? n).opacity)).toBe('1');
              const after = await rect(c);
              expect(after.height, `${where}: alto con el mouse`).toBeCloseTo(before.height, 0);
              expect((await rect(c.getByTestId('kanban-card-preview'))).top - after.top, `${where}: la vista previa no se mueve`).toBeCloseTo(preview.top - before.top, 0);
              const m = await rect(move);
              const tm = await rect(c.getByTestId('kanban-card-time'));
              expect(m.top >= after.top && m.bottom <= after.bottom && m.right <= after.right, `${where}: el botón queda dentro de la tarjeta`).toBe(true);
              expect(m.top >= tm.bottom || m.bottom <= tm.top || m.left >= tm.right || m.right <= tm.left, `${where}: el botón no tapa la hora`).toBe(true);
            }
            if (look === 'current' || look === 'retro') await shot(page, `fit-${look}-${theme}-${size.width}-hover`);
            // Sin el mouse encima, "Mover a…" no se ve.
            await page.mouse.move(size.width - 2, size.height - 2);
            await expect.poll(() => card(plainId).getByRole('button').evaluate((n) => getComputedStyle(n.closest('[data-no-gesture]') ?? n).opacity)).toBe('0');
          });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await request.put('/api/groups/kanban', { data: { on: false } }).catch(() => null);
  }
});
