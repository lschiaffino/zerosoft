import { expect, type Page } from '@playwright/test';

/**
 * "Sync now" de la primera cuenta de Gmail en /app/inbox/settings, hasta que la
 * cuenta dice "Synced". Al volver del OAuth (falso) la página llega entera del
 * servidor: el aviso "Gmail is connected." y el botón se ven antes de que React
 * hidrate, y un clic en ese hueco no hace nada (el botón solo tiene onClick).
 * Se vuelve a apretar mientras no diga "Synced" y el botón no esté ocupado
 * (deshabilitado mientras corre una sincronización), así un clic que sí llegó no
 * se pisa. Sincronizar dos veces no duplica nada: es incremental.
 */
export async function syncGmail(page: Page, timeout = 30_000): Promise<void> {
  const card = page.getByTestId('inbox-gmail-card');
  const button = card.getByTestId('inbox-email-sync').first();
  const synced = card.getByText(/Synced/).first();
  // La cuenta aparece al volver del OAuth: antes no hay botón.
  await expect(button).toBeVisible({ timeout });
  await expect(async () => {
    if (await synced.isVisible()) return;
    if (await button.isEnabled()) await button.click();
    await expect(synced).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout });
}
