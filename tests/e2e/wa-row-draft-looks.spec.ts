import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * "Borrador:" en la fila del chat de Inbox se lee en los cinco aspectos (Ajustes › Apariencia), en claro y en oscuro,
 * a 1280 (la fila abierta, marcada) y a 390 (la fila al volver a la lista). En Retro la fila abierta es la selección
 * azul de Windows y "Borrador:" iba en el azul de la marca: casi invisible. Con el WhatsApp falso; nombres y textos
 * inventados. Por testid y clase del componente, nunca por el texto visible.
 */

test.describe.configure({ timeout: 480_000 });

// Un workspace propio: la prueba cambia el aspecto de la cuenta.
const email = ownWorkspace('row-draft-looks');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Contraste entre el texto y el primer fondo opaco de sus ancestros (los colores pasan por un canvas: rgb, oklch o color()). */
async function draftContrast(label: Locator): Promise<{ ratio: number; fg: string; bg: string }> {
  return label.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rgba = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    let node: Element | null = el;
    let bg = 'rgb(255, 255, 255)';
    while (node) {
      const c = getComputedStyle(node).backgroundColor;
      if (rgba(c)[3] > 200) {
        bg = c;
        break;
      }
      node = node.parentElement;
    }
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const fg = getComputedStyle(el).color;
    const [hi, lo] = [lum(rgba(fg)), lum(rgba(bg))].sort((a, b) => b - a);
    return { ratio: (hi + 0.05) / (lo + 0.05), fg, bg };
  });
}

async function noSideScroll(page: Page, where: string) {
  const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(side, `${where}: scroll de costado`).toBeLessThanOrEqual(0);
}

test('Inbox: "Borrador:" en la fila se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, {
    data: { events: [{ type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: p, senderName: `Borrador ${uid()}`, providerMessageId: `rd-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
  const field = page.locator('.ib-wa-thread .wa-composer textarea').first();

  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          await test.step(`${look} ${theme} ${width}`, async () => {
            // Fuera de la app antes de cambiar tema y ancho: la página del paso anterior, abierta, se recargaba sola y
            // cortaba el goto con net::ERR_ABORTED (CI del PR #1911, 2026-12-28), como en switchLook.
            await page.goto('about:blank');
            await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(field).toBeVisible({ timeout: 90_000 });
            // Que el borrador llegue a guardarse antes de borrarlo al final del paso.
            const saved = page.waitForResponse((r) => r.url().includes(`/api/inbox/threads/${threadId}`) && r.request().method() === 'PATCH');
            await field.fill(`te paso el precio mañana ${uid()}`);
            await saved;
            if (width < 500) {
              // En el teléfono la lista vuelve con la flecha de la cabecera.
              await page.locator('.ib-wa-thread .ib-wa-back').click();
              await expect(row).toBeVisible({ timeout: 30_000 });
            }
            const label = row.locator('.wa-row-draft');
            await expect(label).toBeVisible();
            const { ratio, fg, bg } = await draftContrast(label);
            expect(ratio, `${look} ${theme} ${width}: ${fg} sobre ${bg}`).toBeGreaterThanOrEqual(3);
            await noSideScroll(page, `${look} ${theme} ${width}`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/row-draft-${look}-${theme}-${width}.png`, animations: 'disabled' });
            // Sin borrador para el paso siguiente.
            if (width < 500) await row.locator('.ib-row-btn').click();
            await expect(field).toBeVisible({ timeout: 30_000 });
            await field.fill('');
            await expect(label).toHaveCount(0);
          });
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
