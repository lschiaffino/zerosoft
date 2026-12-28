import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Tickets: "Exportar la vista" (CSV o Excel con los filtros y las columnas de la tabla) y el export de
 * Ajustes. Workspace propio: lo que se cuenta en el archivo no depende de otros archivos.
 */
ownWorkspace('crm-tickets-export');
test.describe.configure({ timeout: 150_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

test('exportar la vista de tickets en CSV y Excel, y desde Ajustes', async ({ page, request }) => {
  const tag = uid();
  await page.goto('/en/app/crm/tickets');
  expect((await request.post('/api/crm/tickets', { data: { name: `Export urgent ${tag}`, priority: 'urgent', source: 'chat' } })).status()).toBe(201);
  expect((await request.post('/api/crm/tickets', { data: { name: `Export calm ${tag}`, priority: 'low' } })).status()).toBe(201);

  // La vista con prioridad urgente: el CSV trae solo ese ticket.
  await page.goto('/en/app/crm/tickets?sv=all&m=1&priority=urgent', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('ticket-row')).toHaveCount(1, NAV);
  await page.getByTestId('export-view').click();
  const [csvDownload] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-view-csv').click()]);
  expect(csvDownload.suggestedFilename()).toMatch(/^crm-tickets-.*\.csv$/);
  const text = fs.readFileSync((await csvDownload.path())!, 'utf8');
  expect(text).toContain(`Export urgent ${tag}`);
  expect(text).not.toContain(`Export calm ${tag}`);
  // El menú se cerró al elegir; Esc no deja nada abierto.
  await page.keyboard.press('Escape');

  // Excel.
  await page.getByTestId('export-view').click();
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-view-xlsx').click()]);
  expect(xlsx.suggestedFilename()).toMatch(/\.xlsx$/);

  // Ajustes › Exportar: la fila de tickets baja todos.
  const res = await request.get('/api/crm/tickets/export?format=csv');
  expect(res.ok()).toBe(true);
  const all = await res.text();
  expect(all).toContain(`Export urgent ${tag}`);
  expect(all).toContain(`Export calm ${tag}`);
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('export-tickets').getByTestId('export-csv')).toHaveAttribute('href', /\/api\/crm\/tickets\/export/);
});
