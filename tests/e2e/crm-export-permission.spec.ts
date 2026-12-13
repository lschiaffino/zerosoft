import fs from 'node:fs';
import { e2eDb } from './helpers/db';
import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: "Puede exportar del CRM" (`crm.export`) para una member. Sin el permiso
 * no ve Exportar vista ni el panel de exportar y la API le dice 403; el owner
 * se lo da (PATCH de Miembros) y ella exporta la vista en CSV y desde Ajustes.
 * El listado con el botón pasa la auditoría a 1280 (claro y oscuro) y a 390 en
 * los cinco aspectos. Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone = false, theme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('CRM: una member con el permiso de exportar exporta lo que ve; sin él, no', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `exp-owner-${tag}@crm-export-perm-e2e.test`;
  const memberEmail = `exp-member-${tag}@crm-export-perm-e2e.test`;

  const owner = await contextFor(browser, baseURL!, ownerEmail);
  expect((await owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Export perm', locale: 'en', apps: ['crm'] } })).ok()).toBe(true);
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  // Con esto queda armado el equipo del workspace.
  await owner.request.get('/api/teams/members');
  const ownerId = String((await sql('SELECT id FROM users WHERE email = ?', [ownerEmail]))[0].id);
  const team = String((await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [ownerId]))[0].id);

  // La member: entra una vez (se crea la cuenta) y queda en el equipo con todas las apps.
  const member = await contextFor(browser, baseURL!, memberEmail);
  await member.request.get('/api/teams/members');
  const memberId = String((await sql('SELECT id FROM users WHERE email = ?', [memberEmail]))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Member ${tag}`, team, memberId]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, memberId]);
  await member.request.post('/api/tours', { data: { kind: 'off', off: true } });

  const res = await owner.request.post('/api/crm/contacts', { data: { firstName: 'Mina', lastName: `Export ${tag}`, email: `mina-${tag}@example.test`, ownerId: memberId } });
  expect(res.ok(), await res.text()).toBe(true);

  // Sin el permiso: ni botón ni panel, y la API dice que no.
  const mp = await member.newPage();
  await mp.goto('/en/app/crm/contacts', { waitUntil: 'domcontentloaded' });
  await settle(mp);
  await expect(mp.locator('main')).toBeVisible();
  await expect(mp.getByTestId('export-view')).toHaveCount(0);
  expect((await member.request.get('/api/crm/export?entity=contacts')).status()).toBe(403);
  await mp.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
  await expect(mp.getByTestId('export-contacts')).toHaveCount(0);

  // El owner le da el permiso.
  const grant = await owner.request.patch(`/api/teams/members/${memberId}`, { data: { capabilities: ['crm.export'] } });
  expect(grant.ok(), await grant.text()).toBe(true);

  // Con el permiso: Exportar vista en CSV y el panel de Ajustes.
  await mp.goto('/en/app/crm/contacts', { waitUntil: 'domcontentloaded' });
  await settle(mp);
  await mp.getByTestId('export-view').click();
  const download = mp.waitForEvent('download');
  await mp.getByTestId('export-view-csv').click();
  const file = await download;
  const text = fs.readFileSync(await file.path(), 'utf8');
  expect(text).toContain(`mina-${tag}@example.test`);
  await mp.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
  await expect(mp.getByTestId('export-contacts')).toBeVisible();
  const api = await member.request.get('/api/crm/export?entity=contacts&format=json');
  expect(api.status()).toBe(200);
  expect(((await api.json()) as Array<{ email: string }>).map((r) => r.email)).toContain(`mina-${tag}@example.test`);
  await mp.close();
  await owner.close();
  await member.close();

  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  try {
    for (const { look, theme, phone } of combos) {
      const ctx = await contextFor(browser, baseURL!, memberEmail, phone, theme);
      try {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
        p.on('response', (r) => {
          if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
        });
        await p.goto('/en/app/crm/contacts', { waitUntil: 'domcontentloaded' });
        await settle(p);
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        if (!phone) await expect(p.getByTestId('export-view')).toBeVisible();
        await check(p, `crm export permission ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await sql('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [team, memberId]).catch(() => undefined);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
