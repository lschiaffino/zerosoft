import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { setTheme } from './responsive-audit';
import { authnRequestOf, b64, idpMetadata, makeIdpKeys, responseXml, signResponse } from '../unit/saml-fixtures';

/**
 * Ajustes › Workspace › SSO SAML (ee/saml, con la licencia de prueba de playwright.config.ts y
 * SAML_DOMAIN_FAKE): el owner de un workspace con un dominio propio (.test) prueba el dominio,
 * conecta un IdP simulado por metadata y prende SSO; después alguien de ese dominio entra desde
 * /auth/sso. El "IdP" vive en el propio servidor de e2e (una URL http://localhost, que
 * SAML_DOMAIN_FAKE acepta; ningún host externo ni intercepción de redirects): el navegador llega
 * ahí con el AuthnRequest, el test firma la respuesta con una clave efímera y la postea al ACS
 * desde esa página, como el formulario autosubmit de un IdP. El ACS la valida y la persona queda
 * adentro como member. En 1280 claro y 390 oscuro, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const IDP_ENTITY = 'http://www.okta.com/exk-e2e';
// Sin ruta en la app: el navegador llega, ve un 404 y el test hace de IdP desde ahí.
const IDP_PATH = '/api/e2e-idp/sso';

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
  const baseURL = test.info().project.use.baseURL as string;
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
    await page.getByTestId('saml-metadata-xml').fill(idpMetadata(IDP_ENTITY, `${baseURL}${IDP_PATH}`, idp.certPem));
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
  const guest = await context(browser, 'session', { viewport: { width: 1280, height: 900 } });
  const p2 = await guest.newPage();
  try {
    await p2.goto('/en/auth/sso', { waitUntil: 'networkidle' });
    await p2.getByTestId('sso-email').fill(person);
    await p2.getByTestId('sso-submit').click();
    // El login redirige al IdP con el AuthnRequest (binding HTTP-Redirect).
    await p2.waitForURL((u) => u.pathname === IDP_PATH && u.searchParams.has('SAMLRequest'), { timeout: 30_000 });
    const { id } = authnRequestOf(p2.url());
    expect(id).not.toBe('');
    const signed = b64(signResponse(responseXml({ issuer: IDP_ENTITY, audience: entity, acsUrl: acs, inResponseTo: id, email: person }), idp));
    // El formulario autosubmit del IdP: POST al ACS desde el navegador, con la cookie del nonce.
    await p2.evaluate(
      ({ action, value }) => {
        const form = document.createElement('form');
        form.method = 'post';
        form.action = action;
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'SAMLResponse';
        input.value = value;
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
      },
      { action: acs, value: signed },
    );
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

test('Single logout: la URL de SLO del IdP en el panel, y cerrar sesión avisa al IdP con un LogoutRequest firmado', async ({ browser }) => {
  test.setTimeout(120_000);
  const baseURL = test.info().project.use.baseURL as string;
  const sloPath = '/api/e2e-idp/slo';
  const ctx = await context(browser, ownerEmail, { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  let acs = '';
  let entity = '';
  try {
    await page.goto('/en/app/settings/workspace', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('saml-panel')).toHaveAttribute('data-state', 'ready');
    acs = await page.getByTestId('saml-acs').inputValue();
    entity = await page.getByTestId('saml-entity').inputValue();
    // Lo que se le da al IdP: la URL de SLO del SP y el certificado con el que firmamos.
    await expect(page.getByTestId('saml-slo')).toHaveValue(/\/api\/sso\/saml\/slo\/[\w-]+$/);
    const certHref = await page.getByTestId('saml-sp-cert').getAttribute('href');
    const cert = await page.request.get(certHref ?? '');
    expect(cert.status()).toBe(200);
    expect(await cert.text()).toContain('BEGIN CERTIFICATE');

    // Una URL sin https no se guarda; una válida sí, y vacía lo apaga.
    const input = page.getByTestId('saml-idp-slo');
    await input.fill('ftp://idp.example/slo');
    await page.getByTestId('saml-slo-save').click();
    await expect(page.getByTestId('saml-error')).toBeVisible();
    await input.fill(`${baseURL}${sloPath}`);
    await page.getByTestId('saml-slo-save').click();
    await expect(page.getByTestId('saml-slo-saved')).toBeVisible();
    await expect(page.getByTestId('saml-error')).toHaveCount(0);
    await expect(page.getByTestId('saml-idp-slo-summary')).toHaveText(`${baseURL}${sloPath}`);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('saml-idp-slo')).toHaveValue(`${baseURL}${sloPath}`);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  } finally {
    await ctx.close();
  }

  // Alguien entra por SSO y después cierra sesión: va al IdP con un LogoutRequest firmado y su sesión ya no vale.
  const person = `grace-${uid()}@${domain}`;
  const guest = await context(browser, 'session', { viewport: { width: 1280, height: 900 } });
  const p2 = await guest.newPage();
  try {
    await p2.goto('/en/auth/sso', { waitUntil: 'networkidle' });
    await p2.getByTestId('sso-email').fill(person);
    await p2.getByTestId('sso-submit').click();
    await p2.waitForURL((u) => u.pathname === IDP_PATH && u.searchParams.has('SAMLRequest'), { timeout: 30_000 });
    const { id } = authnRequestOf(p2.url());
    const signed = b64(signResponse(responseXml({ issuer: IDP_ENTITY, audience: entity, acsUrl: acs, inResponseTo: id, email: person }), idp));
    await p2.evaluate(
      ({ action, value }) => {
        const form = document.createElement('form');
        form.method = 'post';
        form.action = action;
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'SAMLResponse';
        input.value = value;
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
      },
      { action: acs, value: signed },
    );
    await p2.waitForURL(/\/en\/app\//, { timeout: 60_000 });
    // Lo mismo que hace el botón de salir antes de cerrar la sesión de NextAuth (lib/sso-sign-out).
    const out = await p2.evaluate(async () => (await (await fetch('/api/sso/saml/logout?locale=en', { method: 'POST' })).json()) as { url: string | null });
    expect(out.url).toBeTruthy();
    const target = new URL(out.url!);
    expect(`${target.origin}${target.pathname}`).toBe(`${baseURL}${sloPath}`);
    expect(target.searchParams.has('SAMLRequest')).toBe(true);
    expect(target.searchParams.has('Signature')).toBe(true);
    const sessions = await sql(
      `SELECT s.revoked_at FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ? AND s.method = 'saml'`,
      [person],
    );
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((r) => r.revoked_at)).toBe(true);
  } finally {
    await guest.close();
  }
});
