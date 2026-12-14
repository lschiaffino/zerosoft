import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * CRM Tickets: import de CSV desde Ajustes › Importar y exportar (columnas del
 * export de tickets de HubSpot). Se elige Tickets, se pega el CSV, el mapeo
 * sale solo, se importa, los tickets quedan con etapa y prioridad, y el
 * historial lo deshace. Workspace propio (la base es compartida). Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `tkimp-owner-${uid()}@crm-tkimp-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'TkImp', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

type TicketRow = { name: string; priority: string | null; stage_name?: string; contact_email?: string | null };

test('importar tickets desde CSV, verlos y deshacer', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  const tag = `tkimp${uid()}`;
  try {
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready');

    await page.getByTestId('imp-entity').selectOption('tickets');
    const csv = [
      'Ticket name,Ticket description,Ticket status,Priority,Email',
      `${tag} one,First,Waiting on us,High,one@${tag}.example`,
      `${tag} two,Second,New,Low,`,
    ].join('\n');
    await page.getByTestId('imp-textarea').fill(csv);
    await page.getByTestId('imp-parse').click();
    await page.getByTestId('imp-next').click();
    await page.getByTestId('imp-run').click();
    await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 30_000 });

    const row = page.getByTestId('crm-import-row');
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('crm-import-created')).toHaveText('2');

    const list = await ok<{ rows: TicketRow[] }>(ctx.request.get(`/api/crm/tickets?q=${tag}`));
    const one = list.rows.find((r) => r.name === `${tag} one`);
    expect(list.rows).toHaveLength(2);
    expect(one?.priority).toBe('high');
    expect(one?.contact_email).toBe(`one@${tag}.example`);

    // El ticket se ve en la tabla de Tickets.
    await page.goto(`/en/app/crm/tickets?q=${tag}&m=1`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('ticket-row')).toHaveCount(2);

    // Deshacer desde el historial.
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    await page.getByTestId('crm-import-row').getByTestId('crm-import-undo').click();
    await page.getByRole('alertdialog').getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByTestId('crm-import-row')).toHaveAttribute('data-undone', 'true');
    const after = await ok<{ rows: TicketRow[] }>(ctx.request.get(`/api/crm/tickets?q=${tag}`));
    expect(after.rows).toHaveLength(0);
  } finally {
    await ctx.close();
  }
});
