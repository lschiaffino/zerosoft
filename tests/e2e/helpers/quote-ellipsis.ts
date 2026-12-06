import { expect, type Locator } from '@playwright/test';

/**
 * La cita de un mensaje largo, en Lines y en Inbox, como WhatsApp Web: termina en "…" para que se note que sigue.
 * Antes se cortaba por caracteres sin "…" y, en una burbuja ancha, el corte entraba justo en las 3 líneas de la
 * cita: se leía como si fuera el mensaje entero. Una cita corta queda igual. Textos inventados.
 */
export const QUOTE_LONG = `${'Este mensaje es largo a propósito para la cita. '.repeat(8)}Fin del mensaje.`;
export const QUOTE_SHORT = 'Corto y entero';

/** El texto de la cita (sin el autor). */
async function quoteText(quote: Locator) {
  return quote.evaluate((el) => (el.querySelector(':scope > span') as HTMLElement | null)?.textContent?.trim() ?? '');
}

/** Las dos citas del chat (`getByTestId('wa-quote')`): la del mensaje largo termina en "…", la corta queda entera. */
export async function expectQuoteEllipsis(quotes: Locator) {
  await expect(quotes).toHaveCount(2, { timeout: 90_000 });
  const texts = [await quoteText(quotes.nth(0)), await quoteText(quotes.nth(1))];
  const long = texts.find((x) => x.startsWith('Este mensaje')) ?? '';
  expect(long.endsWith('…'), long).toBe(true);
  expect(long).not.toContain('Fin del mensaje');
  expect(texts).toContain(QUOTE_SHORT);
}
