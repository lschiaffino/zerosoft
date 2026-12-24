import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Las otras pantallas de Lines (envíos, tickets, tareas, contactos, plantillas, analytics, borradores y ajustes) y de
 * Inbox (ajustes), en los cinco aspectos (Ajustes › Apariencia), claro y oscuro, a 1280 y a 390: nada hace scroll de
 * costado, ningún botón, pestaña ni título queda afuera de la ventana y ningún título se corta sin puntos suspensivos.
 * Junta todo lo que encuentra y falla al final con la lista, así cada corrida deja todas las capturas (en CI van a
 * e2e-results/shots, artifact e2e-results-<parte>, para la QA visual). Con el WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 900_000 });

// Un workspace propio: la prueba cambia el aspecto de la cuenta.
ownWorkspace('lines-pages-looks');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

const SCREENS: ReadonlyArray<readonly [string, string]> = [
  ['lines-broadcasts', '/en/app/lines/broadcasts'],
  ['lines-broadcast-new', '/en/app/lines/broadcasts/new'],
  ['lines-tickets', '/en/app/lines/tickets'],
  ['lines-tasks', '/en/app/lines/tasks'],
  ['lines-contacts', '/en/app/lines/contacts'],
  ['lines-templates', '/en/app/lines/templates'],
  ['lines-analytics', '/en/app/lines/analytics'],
  ['lines-drafts', '/en/app/lines/drafts'],
  ['lines-settings-numbers', '/en/app/lines/settings?tab=numbers'],
  ['lines-settings-tickets', '/en/app/lines/settings?tab=tickets'],
  ['lines-settings-access', '/en/app/lines/settings?tab=access'],
  ['inbox-settings', '/en/app/inbox/settings'],
];

/** Lo que se ve mal en la pantalla abierta: scroll de costado, controles afuera de la ventana, títulos cortados. */
async function findProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.push(`side scroll ${document.documentElement.scrollWidth}>${vw}`);
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3, button, [role="tab"], a.btn, .btn'))) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(el).visibility === 'hidden') continue;
      // Dentro de algo que se desplaza o recorta (una tabla ancha, una fila de pestañas), salir del borde es a propósito.
      let p = el.parentElement;
      let scroller = false;
      while (p && p !== document.body) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) {
          scroller = true;
          break;
        }
        p = p.parentElement;
      }
      const name = `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}"`;
      if (!scroller && (box.right > vw + 1 || box.left < -1)) out.push(`off screen ${name} ${Math.round(box.left)}..${Math.round(box.right)}`);
      if (/^H[1-3]$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).textOverflow !== 'ellipsis') out.push(`cut title ${name}`);
    }
    return out;
  });
}

test('Lines e Inbox: las otras pantallas en los cinco aspectos, sin scroll de costado ni cosas afuera', async ({ page, request, baseURL }) => {
  // Una línea falsa con un chat de nombre largo y un grupo, y el WhatsApp falso de Inbox: las pantallas tienen datos.
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ventas Mayoristas Región Norte ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = phone();
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: {
      events: [
        { type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: `Bartolomeo Fernández de la Cuesta y Montenegro ${uid()}`, providerMessageId: `lpl-${uid()}`, body: 'hola, ¿me pasás el presupuesto?', timestamp: new Date().toISOString() },
        { type: 'message', chatId: `1203630${Date.now()}@g.us`, isGroup: true, groupName: `Distribuidora Internacional del Sur Operaciones ${uid()}`, fromMe: false, senderPhone: phone(), senderName: 'Hortensia Villalobos', providerMessageId: `lpl-${uid()}`, body: 'hola equipo', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const problems: string[] = [];
  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        for (const [name, url] of SCREENS) {
          const tag = `${name}-${look}-${theme}-${width}`;
          await test.step(tag, async () => {
            const resp = await page.goto(url, { waitUntil: 'networkidle' });
            expect.soft(resp?.status(), tag).toBeLessThan(400);
            await expect.soft(page.locator('html')).toHaveAttribute('data-look', look);
            for (const x of await findProblems(page)) problems.push(`${tag}: ${x}`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/pages-${tag}.png`, animations: 'disabled' });
          });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(problems, problems.join('\n')).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
});
