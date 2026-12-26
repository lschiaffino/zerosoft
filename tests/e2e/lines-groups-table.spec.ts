import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Lines › Grupos como una vista de Linear, contra el proveedor y el HubSpot
 * falsos: el mismo grupo de WhatsApp en dos líneas es una sola fila (con las
 * dos líneas y una sola empresa de HubSpot), el filtro por línea (una, varias
 * o todas), el selector de columnas (también propiedades de la empresa), el
 * orden y que la vista se recuerde. Nada sale a internet ni a WhatsApp.
 *
 * Nombres, teléfonos y empresas son inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const TOKEN = 'pat-na1-e2e-lines-groups-table';
const VIEW_STORE = 'zs-groups-view-v1';
/** Con SHOTS=<carpeta>, capturas para revisar a ojo. */
const SHOTS = process.env.SHOTS;

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

interface NumberInfo {
  id: string;
  webhookPath: string;
}

async function fakeNumber(request: APIRequestContext, name: string): Promise<NumberInfo> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookPath: new URL(info.webhookUrl).pathname };
}

/** El grupo `jid` recibe un mensaje en esa línea; devuelve el id de su chat en esa línea. */
async function groupIn(request: APIRequestContext, n: NumberInfo, jid: string, name: string): Promise<string> {
  const res = await request.post(n.webhookPath, {
    data: {
      events: [{ type: 'message', chatId: jid, isGroup: true, chatName: name, fromMe: false, senderPhone: '5490000000177', senderName: 'Cliente de prueba', providerMessageId: `gt-${uid()}`, body: 'Hola' }],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const found = (await (await request.get(`/api/groups/chats?kind=group&number=${n.id}&q=${encodeURIComponent(name)}`)).json()) as { rows: Array<{ id: string; name: string }> };
  const chat = found.rows.find((r) => r.name === name);
  expect(chat, `chat ${name}`).toBeTruthy();
  return chat!.id;
}

let jidSeq = 0;
const newJid = () => `1203635${String(Date.now()).slice(-8)}${++jidSeq}@g.us`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

test.afterAll(async ({ request }) => {
  // El workspace compartido queda sin HubSpot, pase lo que pase.
  await request.delete('/api/groups/hubspot').catch(() => null);
});

const groupRow = (page: Page, jid: string) => page.locator(`tr[data-group="${jid}"]`);

async function openList(page: Page, tag: string) {
  // Con `next dev` la ruta de la tabla compila en el primer pedido (puede tardar más que un expect): se pide antes.
  await page.request.get('/api/groups/table?tz=0', { timeout: 120_000 });
  await page.goto('/en/app/lines/list', { waitUntil: 'networkidle' });
  await page.evaluate((key) => window.localStorage.removeItem(key), VIEW_STORE);
  await page.reload({ waitUntil: 'networkidle' });
  // Con `next dev` la primera carga puede recompilar: se vuelve a escribir hasta que la tabla responde.
  await expect(async () => {
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
    await expect(page.locator('tbody tr').first()).toContainText(tag, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

test('un grupo en dos líneas es una fila; filtro por línea, columnas de HubSpot, orden y vista guardada', async ({ page, request, browser, baseURL }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const ventas = await fakeNumber(request, `Ventas ${tag}`);
  const soporte = await fakeNumber(request, `Soporte ${tag}`);
  const shared = newJid();
  const onlyVentas = newJid();
  const onlySoporte = newJid();
  const sharedName = `Acme compartido ${tag}`;
  const ventasName = `Beta ventas ${tag}`;
  const soporteName = `Zeta soporte ${tag}`;
  const sharedInVentas = await groupIn(request, ventas, shared, sharedName);
  const sharedInSoporte = await groupIn(request, soporte, shared, sharedName);
  await groupIn(request, ventas, onlyVentas, ventasName);
  await groupIn(request, soporte, onlySoporte, soporteName);

  // HubSpot conectado; la empresa se vincula desde una sola línea y vale para el grupo.
  // Una empresa propia del test en el HubSpot falso, con un valor de Plan que se busca en la tabla.
  const companyId = `97${String(Date.now()).slice(-7)}`;
  const companyName = `Orbit Freight ${tag}`;
  const created = await request.post('/api/groups/hubspot/fake', { data: { create: { id: companyId, properties: { name: companyName, plan_tier: 'scale', numberofemployees: '120' } } } });
  expect(created.ok(), await created.text()).toBe(true);
  await request.delete('/api/groups/hubspot');
  const connected = await request.post('/api/groups/hubspot', { data: { token: TOKEN } });
  expect(connected.ok(), await connected.text()).toBe(true);
  const linked = await request.post('/api/groups/hubspot/links', { data: { chatId: sharedInVentas, type: 'company', objectId: companyId } });
  expect(linked.ok(), await linked.text()).toBe(true);
  const other = (await (await request.get(`/api/groups/hubspot/links?chat=${sharedInSoporte}`)).json()) as { links: Array<{ type: string; id: string }> };
  expect(other.links).toMatchObject([{ type: 'company', id: companyId }]);

  await openList(page, tag);

  // ---------- Una fila por grupo, con sus dos líneas y su empresa ----------
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await expect(groupRow(page, shared)).toHaveCount(1);
  // Las líneas en una sola fila: la principal como link y "+1" con la otra en el tooltip.
  const lines = groupRow(page, shared).locator('.gr-gt-lines');
  await expect(lines.getByRole('link')).toHaveCount(1);
  // El nombre de la línea lleva al lado sus últimos dígitos (lib/line-label.ts): se comparan sin ellos.
  const firstLine = (await lines.getByRole('link').innerText()).trim().replace(/\s*···\d{4}$/, '');
  const [mainChat, otherLine] = firstLine === `Ventas ${tag}` ? [sharedInVentas, `Soporte ${tag}`] : [sharedInSoporte, `Ventas ${tag}`];
  expect([`Ventas ${tag}`, `Soporte ${tag}`]).toContain(firstLine);
  await expect(lines.getByRole('link')).toHaveAttribute('href', new RegExp(`/app/lines/list/${mainChat}$`));
  const more = lines.getByTestId('groups-more-lines');
  await expect(more).toHaveAttribute('title', new RegExp(`^${otherLine}( ···\\d{4})?$`));
  await expect(more).toContainText('+1');
  const box = (await lines.boundingBox())!;
  expect(box.height).toBeLessThan(40);
  const company = groupRow(page, shared).getByRole('link', { name: `Open ${companyName} in HubSpot` });
  await expect(company).toHaveAttribute('href', new RegExp(`^https://app\\.hubspot\\.com/contacts/\\d+/record/0-2/${companyId}$`));
  await expect(company).toHaveAttribute('target', '_blank');
  await expect(groupRow(page, onlyVentas)).toContainText('Not linked');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-table.png` });

  // ---------- La barra entra en una fila; lo que se usa menos va en "⋯" ----------
  // Todos los controles comparten la misma franja vertical (el separador vacío no cuenta).
  const boxes = await page
    .locator('.gr-gt-toolbar > *')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => [Math.round(r.top), Math.round(r.bottom)]));
  expect(Math.max(...boxes.map((b) => b[0])), `toolbar en una fila: ${JSON.stringify(boxes)}`).toBeLessThan(Math.min(...boxes.map((b) => b[1])));
  await expect(page.getByRole('button', { name: 'Import CSV' })).toHaveCount(0);
  await page.getByTestId('groups-more-button').click();
  const moreMenu = page.getByRole('group', { name: 'More actions' });
  await expect(moreMenu.getByRole('link', { name: 'Group templates' })).toBeVisible();
  await expect(moreMenu.getByRole('button', { name: 'Join with link' })).toBeVisible();
  await expect(moreMenu.getByRole('button', { name: 'Import CSV' })).toBeVisible();
  await expect(moreMenu.getByRole('link', { name: 'Link groups to HubSpot' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-more.png` });
  await page.keyboard.press('Escape');
  await expect(moreMenu).toHaveCount(0);

  // ---------- Filtro por línea: una, varias, todas ----------
  const linesButton = page.getByTestId('groups-lines-button');
  await expect(linesButton).toContainText('All lines');
  await linesButton.click();
  const linesMenu = page.getByRole('group', { name: 'Filter by line' });
  await linesMenu.getByLabel(`Soporte ${tag}`).check();
  await expect(linesButton).toContainText(`Soporte ${tag}`);
  await expect(groupRow(page, onlyVentas)).toHaveCount(0);
  await expect(groupRow(page, onlySoporte)).toHaveCount(1);
  // El grupo compartido sigue, una vez y con las dos líneas.
  await expect(groupRow(page, shared)).toHaveCount(1);
  await expect(groupRow(page, shared).getByTestId('groups-more-lines')).toContainText('+1');
  await linesMenu.getByLabel(`Ventas ${tag}`).check();
  await expect(linesButton).toContainText('2 lines');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-lines.png` });
  await linesMenu.getByLabel('All lines').check();
  await expect(linesButton).toContainText('All lines');
  await page.keyboard.press('Escape');
  await expect(linesMenu).toHaveCount(0);
  await expect(linesButton).toBeFocused();

  // ---------- Columnas: una propiedad de la empresa de HubSpot ----------
  await page.getByTestId('groups-columns-button').click();
  const columns = page.getByRole('group', { name: 'Columns' });
  await page.getByRole('searchbox', { name: 'Search columns' }).fill('plan');
  await columns.getByLabel('Plan', { exact: true }).check();
  // El valor de la empresa se ve (la etiqueta de la opción, no el valor interno).
  await expect(page.getByRole('columnheader', { name: 'Plan' })).toBeVisible();
  // La celda de una empresa vinculada se edita (un botón con el valor); la del grupo sin empresa, no.
  await expect(groupRow(page, shared).getByRole('button', { name: `Edit Plan for ${sharedName}` })).toHaveText('Scale');
  await expect(groupRow(page, onlyVentas).getByText('Scale', { exact: true })).toHaveCount(0);
  await expect(groupRow(page, onlyVentas).getByRole('button', { name: `Edit Plan for ${ventasName}` })).toHaveCount(0);
  // Orden desde el menú, con el selector sutil y el teclado.
  await page.getByTestId('groups-sort-by').click();
  await expect(page.getByRole('listbox', { name: 'Sort by' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox', { name: 'Sort by' })).toHaveCount(0);
  // El Esc del selector no cierra el menú de columnas.
  await expect(columns).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-columns.png` });
  await page.keyboard.press('Escape');
  await expect(columns).toHaveCount(0);
  // Ocultar una columna del grupo.
  await page.getByTestId('groups-columns-button').click();
  await columns.getByLabel('Members', { exact: true }).uncheck();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('columnheader', { name: 'Members' })).toHaveCount(0);

  // ---------- Orden: por nombre, ascendente y descendente ----------
  const names = () => page.locator('tbody tr .gr-gt-name').allInnerTexts();
  await page.getByRole('columnheader', { name: 'Group' }).getByRole('button').click();
  await expect(page.getByRole('columnheader', { name: 'Group' })).toHaveAttribute('aria-sort', 'ascending');
  await expect.poll(names).toEqual([sharedName, ventasName, soporteName]);
  await page.getByRole('columnheader', { name: 'Group' }).getByRole('button').click();
  await expect(page.getByRole('columnheader', { name: 'Group' })).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(names).toEqual([soporteName, ventasName, sharedName]);

  // ---------- La vista se recuerda al volver ----------
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
  await expect(page.getByRole('columnheader', { name: 'Plan' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Members' })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Group' })).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(names).toEqual([soporteName, ventasName, sharedName]);

  // ---------- Quitar la empresa desde la otra línea la quita del grupo ----------
  const unlinked = await request.delete(`/api/groups/hubspot/links?chat=${sharedInSoporte}&type=company`);
  expect(unlinked.ok(), await unlinked.text()).toBe(true);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
  await expect(groupRow(page, shared)).toContainText('Not linked');

  // ---------- Teléfono, claro y oscuro ----------
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const mobile = await phone.newPage();
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(phone, baseURL!, theme);
      await mobile.goto('/en/app/lines/list', { waitUntil: 'domcontentloaded' });
      await settle(mobile);
      await mobile.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
      await expect(mobile.locator(`tr[data-group="${shared}"]`)).toBeVisible();
      await check(mobile, `lines grupos tabla 390 ${theme}`);
      if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/gt-390-${theme}.png`, fullPage: true });
      await mobile.getByTestId('groups-columns-button').click();
      await expect(mobile.getByRole('group', { name: 'Columns' })).toBeVisible();
      await check(mobile, `lines grupos columnas 390 ${theme}`);
      await mobile.keyboard.press('Escape');
      await mobile.getByTestId('groups-lines-button').click();
      await check(mobile, `lines grupos lineas 390 ${theme}`);
      await mobile.keyboard.press('Escape');
    }
  } finally {
    await phone.close();
  }

  await page.evaluate((key) => window.localStorage.removeItem(key), VIEW_STORE);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('dueño, negocio y etapa de HubSpot; columna propia nueva y edición en la celda en todas las líneas', async ({ page, request, browser, baseURL }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const ventas = await fakeNumber(request, `Ventas ${tag}`);
  const soporte = await fakeNumber(request, `Soporte ${tag}`);
  const shared = newJid();
  const sharedName = `Acme celdas ${tag}`;
  const inVentas = await groupIn(request, ventas, shared, sharedName);
  const inSoporte = await groupIn(request, soporte, shared, sharedName);
  await request.delete('/api/groups/hubspot');
  const connected = await request.post('/api/groups/hubspot', { data: { token: TOKEN } });
  expect(connected.ok(), await connected.text()).toBe(true);
  expect((await request.post('/api/groups/hubspot/links', { data: { chatId: inVentas, type: 'company', objectId: '9001' } })).ok()).toBe(true);
  expect((await request.post('/api/groups/hubspot/links', { data: { chatId: inSoporte, type: 'deal', objectId: '8001' } })).ok()).toBe(true);

  await openList(page, tag);
  const row = groupRow(page, shared);

  // ---------- Dueño (propiedad de la empresa), negocio y etapa ----------
  await page.getByTestId('groups-columns-button').click();
  const columns = page.getByRole('group', { name: 'Columns' });
  for (const name of ['HubSpot deal', 'Deal stage']) await columns.getByRole('group', { name: 'Group' }).getByLabel(name, { exact: true }).check();
  // El dueño es una propiedad de la empresa.
  await columns.getByRole('group', { name: 'HubSpot company properties' }).getByLabel('Company owner', { exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('columnheader', { name: 'HubSpot deal' })).toBeVisible();
  const deal = row.getByRole('link', { name: 'Open Acme Logistics renewal in HubSpot' });
  await expect(deal).toHaveAttribute('href', /\/record\/0-3\/8001$/);
  const cellTexts = async () => (await row.locator('td').allInnerTexts()).map((x) => x.trim());
  // Dueño y etapa con valor (los nombres vienen del HubSpot falso).
  const headers = (await page.locator('thead th').allInnerTexts()).map((x) => x.trim());
  const ownerAt = headers.indexOf('Company owner');
  const stageAt = headers.indexOf('Deal stage');
  expect(ownerAt).toBeGreaterThan(0);
  await expect.poll(async () => (await cellTexts())[ownerAt]).not.toBe('');
  await expect.poll(async () => (await cellTexts())[stageAt]).not.toBe('');

  // ---------- Columna propia nueva desde Columnas ----------
  const prop = `Tier ${tag}`;
  await page.getByTestId('groups-columns-button').click();
  await page.getByTestId('groups-new-column').click();
  const dialog = page.getByRole('dialog', { name: 'New column' });
  await dialog.getByLabel('Property name').fill(prop);
  await dialog.getByLabel('Type').selectOption('select');
  await dialog.getByLabel('Options, comma separated').fill('Gold, Silver');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-newcol.png` });
  await dialog.getByRole('button', { name: 'Add column' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: prop })).toBeVisible();
  const defs = (await (await request.get('/api/groups/properties')).json()) as { properties: Array<{ id: string; key: string; label: string }> };
  const def = defs.properties.find((d) => d.label === prop)!;
  expect(def).toBeTruthy();

  try {
    // ---------- Edición en la celda: Esc cancela y devuelve el foco ----------
    const cell = row.getByRole('button', { name: `Edit ${prop} for ${sharedName}` });
    await cell.click();
    const editor = page.getByRole('dialog', { name: `Edit ${prop} for ${sharedName}` });
    await expect(editor).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-celleditor.png` });
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(cell).toBeFocused();

    // Guardar: la celda muestra el valor y el grupo lo tiene en sus dos líneas.
    await cell.click();
    await editor.getByLabel(prop).selectOption('Gold');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(editor).toHaveCount(0);
    await expect(cell).toContainText('Gold');
    for (const id of [inVentas, inSoporte]) {
      const chat = (await (await request.get(`/api/groups/chats/${id}`)).json()) as { chat: { properties: Record<string, unknown> } };
      expect(chat.chat.properties[def.key]).toBe('Gold');
    }
    // Sigue después de recargar (con la vista guardada).
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
    await expect(row.getByRole('button', { name: `Edit ${prop} for ${sharedName}` })).toContainText('Gold');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/gt-edited.png` });

    // ---------- Teléfono, claro y oscuro ----------
    const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
    try {
      const mobile = await phone.newPage();
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(phone, baseURL!, theme);
        await mobile.goto('/en/app/lines/list', { waitUntil: 'domcontentloaded' });
        await settle(mobile);
        await mobile.evaluate(
          ([key, cols]) => window.localStorage.setItem(key, JSON.stringify({ columns: cols, sort: null, status: [], filters: {} })),
          [VIEW_STORE, ['lines', 'company', 'hs:hubspot_owner_id', 'deal', 'stage', `prop:${def.key}`, 'activity']] as const,
        );
        await mobile.reload({ waitUntil: 'domcontentloaded' });
        await settle(mobile);
        await mobile.getByRole('searchbox', { name: 'Search by name' }).fill(tag);
        const mrow = mobile.locator(`tr[data-group="${shared}"]`);
        await expect(mrow).toBeVisible();
        await check(mobile, `lines grupos celdas 390 ${theme}`);
        if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/gt-cells-390-${theme}.png`, fullPage: true });
        await mrow.getByRole('button', { name: `Edit ${prop} for ${sharedName}` }).click();
        await expect(mobile.getByRole('dialog', { name: `Edit ${prop} for ${sharedName}` })).toBeVisible();
        await check(mobile, `lines grupos editor 390 ${theme}`);
        if (SHOTS) await mobile.screenshot({ path: `${SHOTS}/gt-editor-390-${theme}.png` });
        await mobile.keyboard.press('Escape');
      }
    } finally {
      await phone.close();
    }
  } finally {
    await request.delete(`/api/groups/properties?id=${def.id}`);
    await page.evaluate((key) => window.localStorage.removeItem(key), VIEW_STORE);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
