import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { setTheme } from './responsive-audit';
import { authnRequestOf, b64, idpMetadata, makeIdpKeys, responseXml, signResponse } from '../unit/saml-fixtures';

/**
 * Ajustes › Workspace › SSO SAML (ee/saml, con la licencia de prueba de playwright.config.ts y
 * SAML_DOMAIN_FAKE): el owner de un workspace con un dominio propio (.test) prueba el dominio,
 * conecta un IdP simulado por metadata y prende SSO; después alguien de ese dominio entra desde
 * /auth/sso: el "IdP" (rutas interceptadas) contesta con una respuesta firmada con una clave
 * efímera, el ACS la valida y la persona queda adentro como member. En 1280 claro y 390 oscuro,
 * sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const IDP_ENTITY = 'http://www.okta.com/exk-e2e';
const IDP_SSO = 'https://idp.e2e-saml.example/app/sso/saml';

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function context(browser: Browser, as: string, opts: Parameters<Browser['newContext']>[0] = {}): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, ...opts });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: as, url: baseURL }]);
  return ctx;
}

const domain = `sso-${uid()}.test`;
const ownerEmail = `owner@${domain}`;
const idp = makeIdpKeys();

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  // Workspace propio del owner, con su dominio en Dominios.
  const ctx = await context(browser, ownerEmail);
  try {
    const res = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'SSO e2e', locale: 'en' } });
    expect(res.ok(), await res.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  } finally {
    await ctx.close();
  }
  await sql("UPDATE teams SET allowed_domains = ? WHERE owner_id = (SELECT id FROM users WHERE email = ?)", [JSON.stringify([domain]), ownerEmail]);
});

test('SSO SAML: probar el dominio, conectar el IdP, prenderlo y entrar por SSO', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await context(browser, ownerEmail, { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  let acs = '';
  let entity = '';
  try {
    await page.goto('/en/app/settings/workspace', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('saml-panel');
    await expect(panel).toHaveAttribute('data-state', 'ready');
    acs = await page.getByTestId('saml-acs').inputValue();
    entity = await page.getByTestId('saml-entity').inputValue();
    expect(acs).toMatch(/\/api\/sso\/saml\/acs\/[\w-]+$/);
    expect(entity).toMatch(/\/api\/sso\/saml\/metadata\/[\w-]+$/);
    const md = await page.request.get(`${entity}?download=1`);
    expect(md.status()).toBe(200);
    expect(await md.text()).toContain(acs);

    // Primero el dominio (sin IdP todavía no hay interruptor).
    const row = page.locator(`[data-testid="saml-domain"][data-domain="${domain}"]`);
    await expect(row).toHaveAttribute('data-verified', '0');
    await expect(page.getByTestId('saml-enabled')).toHaveCount(0);
    await row.getByTestId('saml-domain-verify').click();
    await expect(row).toHaveAttribute('data-verified', '1');

    await page.getByTestId('saml-source').selectOption('xml');
    await page.getByTestId('saml-metadata-xml').fill(idpMetadata(IDP_ENTITY, IDP_SSO, idp.certPem));
    await page.getByTestId('saml-save').click();
    await expect(page.getByTestId('saml-idp-summary')).toBeVisible();
    await expect(page.getByTestId('saml-error')).toHaveCount(0);

    const enabled = page.getByTestId('saml-enabled');
    await expect(enabled).toBeEnabled();
    // Controlado: queda prendido cuando el servidor guarda, no en el click.
    await enabled.click();
    await expect(enabled).toBeChecked();
    await expect(page.getByTestId('saml-error')).toHaveCount(0);
    await expect(page.getByTestId('saml-enforce')).toBeEnabled();
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    // Recargar conserva todo.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('saml-panel')).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('saml-enabled')).toBeChecked();
  } finally {
    await ctx.close();
  }

  // Alguien del dominio entra por SSO con el IdP simulado.
  const person = `ada-${uid()}@${domain}`;
  const baseURL = test.info().project.use.baseURL as string;
  const guest = await context(browser, 'session', { viewport: { width: 1280, height: 900 } });
  const p2 = await guest.newPage();
  try {
    // El IdP: recibe el AuthnRequest y vuelve (por una página del mismo sitio, como haría el
    // formulario autosubmit del IdP) con la respuesta firmada al ACS.
    await guest.route(`${IDP_SSO}**`, async (route) => {
      const { id } = authnRequestOf(route.request().url());
      const signed = b64(signResponse(responseXml({ issuer: IDP_ENTITY, audience: entity, acsUrl: acs, inResponseTo: id, email: person }), idp));
      const html = `<!doctype html><form id="f" method="post" action="${acs}"><input type="hidden" name="SAMLResponse" value="${signed}"></form><script>document.getElementById('f').submit()</script>`;
      await guest.route(`${baseURL}/__e2e-idp-post`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
      await route.fulfill({ status: 302, headers: { location: `${baseURL}/__e2e-idp-post` } });
    });
    await p2.goto('/en/auth/sso', { waitUntil: 'networkidle' });
    await p2.getByTestId('sso-email').fill(person);
    await p2.getByTestId('sso-submit').click();
    await p2.waitForURL(/\/en\/app\//, { timeout: 60_000 });
    const rows = await sql(
      `SELECT m.role FROM team_members m JOIN users u ON u.id = m.user_id
       WHERE u.email = ? AND m.team_id = (SELECT id FROM teams WHERE owner_id = (SELECT id FROM users WHERE email = ?) ORDER BY created_at LIMIT 1)`,
      [person, ownerEmail],
    );
    expect(rows.map((r) => r.role)).toEqual(['member']);
  } finally {
    await guest.close();
  }
});

test('SSO SAML en 390 y oscuro: sin scroll lateral en el panel ni en la pantalla de entrar', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await context(browser, ownerEmail, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await setTheme(ctx, baseURL, 'dark');
  const page = await ctx.newPage();
  try {
    await page.goto('/en/app/settings/workspace', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('saml-panel')).toHaveAttribute('data-state', 'ready');
    await page.getByTestId('saml-panel').scrollIntoViewIfNeeded();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.getByTestId('saml-source').selectOption('manual');
    await expect(page.getByTestId('saml-idp-cert')).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  } finally {
    await ctx.close();
  }
  const anon = await context(browser, 'session', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await setTheme(anon, baseURL, 'dark');
  const p2 = await anon.newPage();
  try {
    await p2.goto('/en/auth/sso?error=sso_required', { waitUntil: 'networkidle' });
    await expect(p2.getByTestId('sso-error')).toHaveAttribute('data-code', 'sso_required');
    await expect(p2.getByTestId('sso-form')).toBeVisible();
    expect(await overflow(p2)).toBeLessThanOrEqual(0);
  } finally {
    await anon.close();
  }
});
