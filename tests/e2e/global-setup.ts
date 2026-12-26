import { request, type FullConfig } from '@playwright/test';
import { globalSetupTimeoutMs } from './dev-heap';

/**
 * Antes de los tests (el servidor ya está arriba: Playwright levanta el webServer antes del globalSetup).
 *
 * Avisos de reunión de Voice apagados para el usuario demo: vienen prendidos por defecto y cualquier reunión que
 * siembra otro spec (p. ej. una reserva de Cal) a menos de 2 minutos abre el aviso flotante, que es otro
 * role="status" y tapa clics de lo que haya debajo (flows.spec en el CI de main del 2026-12-24: Link con la
 * tecla C, Share y Comments de Docs, Docs en mobile, routing form de Cal). Los specs de los avisos los prenden
 * ellos mismos (voice-parity-2) o simulan la respuesta (voice-reminder-place).
 *
 * Con E2E_DEV=1 el pedido espera más (globalSetupTimeoutMs): next dev compila la ruta la primera vez.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) return;
  const ctx = await request.newContext({ baseURL });
  try {
    const res = await ctx.patch('/api/voice/settings', { data: { reminders: false }, timeout: globalSetupTimeoutMs(process.env) });
    if (!res.ok()) console.warn(`[global-setup] avisos de Voice: ${res.status()}`);
  } finally {
    await ctx.dispose();
  }
}
