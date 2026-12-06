import { expect, type Locator, type Page } from '@playwright/test';

/**
 * La fila de un grupo en la lista de chats, en Lines y en Inbox, como WhatsApp Web: "Nombre: mensaje…".
 * El nombre de quien mandó se ve entero aunque el mensaje sea largo (antes encogía junto con el mensaje y
 * quedaba "Caro T…" en Lines y "C…" en Inbox). Un nombre larguísimo sí se corta, y el mensaje se sigue viendo.
 */
export const ROW_LONG_BODY = 'Este mensaje es largo a propósito para que no entre en la fila de la lista y se corte con puntos suspensivos al final';
export const ROW_LONG_NAME = 'Nombre de prueba larguísimo que no entra en ningún lado aunque la lista sea ancha';

async function measure(sender: Locator) {
  return sender.evaluate((el) => {
    const text = el.nextElementSibling as HTMLElement | null;
    return { clipped: el.scrollWidth > el.clientWidth + 1, textWidth: text ? text.getBoundingClientRect().width : 0 };
  });
}

/** `shortRow`: un grupo cuyo último mensaje es largo y lo mandó alguien de nombre corto; `longRow`: de nombre larguísimo. A 1280 y 390. */
export async function expectSenderRows(page: Page, shortRow: Locator, longRow: Locator) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const short = shortRow.getByTestId('row-sender');
    // La primera carga de la lista puede tardar (next dev compila la ruta): se espera a que aparezca la fila.
    await expect(short).toBeVisible({ timeout: 90_000 });
    await expect.poll(async () => (await measure(short)).clipped, { message: `nombre corto recortado a ${width}` }).toBe(false);
    expect((await measure(short)).textWidth).toBeGreaterThan(40);
    const long = await measure(longRow.getByTestId('row-sender'));
    expect(long.clipped, `nombre largo sin recortar a ${width}`).toBe(true);
    expect(long.textWidth, `el mensaje no se ve a ${width}`).toBeGreaterThan(24);
  }
}
