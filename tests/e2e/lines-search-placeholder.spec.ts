import { expect, test } from '@playwright/test';

/**
 * El buscador de la lista de Lines entra entero, como el de Inbox y el de WhatsApp Web. Antes el texto
 * de ayuda se cortaba ("Search chats an…") al lado de los botones de filtro, pospuestos y leídos.
 * En inglés, español y portugués, a 1280 y a 390.
 */

for (const locale of ['en', 'es', 'pt'] as const) {
  test(`Lines: el texto del buscador entra entero (${locale})`, async ({ page }) => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
      await page.goto(`/${locale}/app/lines/inbox`, { waitUntil: 'networkidle' });
      const input = page.locator('[data-tour="lines-search"] input[type="search"]');
      await expect(input).toBeVisible();
      const fit = await input.evaluate((el) => {
        const field = el as HTMLInputElement;
        const cs = getComputedStyle(field);
        const probe = document.createElement('span');
        probe.textContent = field.placeholder;
        probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
        document.body.appendChild(probe);
        const text = probe.getBoundingClientRect().width;
        probe.remove();
        // El ancho de la caja menos relleno y borde (clientWidth no sirve en un input de búsqueda).
        const px = (v: string) => parseFloat(v) || 0;
        const room = field.getBoundingClientRect().width - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
        return { text, room, placeholder: field.placeholder };
      });
      expect(fit.placeholder.length).toBeGreaterThan(0);
      expect(fit.text, `${locale} ${width}: "${fit.placeholder}"`).toBeLessThanOrEqual(fit.room + 1);
    }
  });
}
