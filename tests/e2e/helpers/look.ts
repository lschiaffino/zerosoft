import { expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Cambia el aspecto de la cuenta (Ajustes › Apariencia) para el próximo `page.goto`.
 *
 * Primero saca la página de la app (about:blank): si queda abierta, se entera del cambio y se recarga sola, y esa
 * recarga cortaba el goto siguiente con net::ERR_ABORTED (CI de main 2026-12-24 en wa-pin-duration y
 * lines-inbox-compose-format, #1741; inbox-snippet-picker en el PR #1694). Usalo en los recorridos por aspectos,
 * siempre seguido de un `page.goto`: después de esto la página está en blanco.
 *
 * `look`: uno de los cinco aspectos de lib/look.ts. `request`: el contexto con la sesión de la cuenta que cambia (por defecto el de la página).
 */
export async function switchLook(page: Page, look: string, request: APIRequestContext = page.request): Promise<void> {
  await page.goto('about:blank');
  expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
}
