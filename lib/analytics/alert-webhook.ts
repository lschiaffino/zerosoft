/**
 * Entrega de alertas de Pulse a un webhook: un Incoming Webhook de Slack, un
 * webhook de Discord o cualquier URL que reciba JSON (Teams con Workflows,
 * Zapier, Make, un servidor propio). Una URL por alerta, guardada cifrada; al
 * cliente solo llega el tipo y una pista enmascarada.
 *
 * Con PULSE_ALERT_WEBHOOK_FAKE=1 nada sale a internet: las entregas quedan en
 * memoria y una URL cuyo camino tiene "/fail" responde 500.
 * Server-only (safeFetch usa dns/http).
 */
import { safeFetch, UnsafeUrlError, assertPublicUrl } from '../safe-fetch';

export type AlertWebhookKind = 'slack' | 'discord' | 'generic';

export const ALERT_WEBHOOK_MAX = 1000;

/** Qué formato espera la URL: Slack y Discord tienen el suyo; el resto recibe el JSON completo. */
export function alertWebhookKind(raw: string): AlertWebhookKind {
  try {
    const u = new URL(raw);
    if (u.hostname === 'hooks.slack.com') return 'slack';
    if (/^(?:canary\.|ptb\.)?discord(?:app)?\.com$/.test(u.hostname) && u.pathname.startsWith('/api/webhooks/')) return 'discord';
  } catch {
    // cae a generic; la validación ya la rechazó antes
  }
  return 'generic';
}

/** Muestra el host y los últimos 4 caracteres, nunca el token entero. */
export function alertWebhookHint(raw: string): string {
  try {
    const u = new URL(raw);
    const tail = `${u.pathname}${u.search}`;
    return tail.length > 4 ? `${u.host}/…${tail.slice(-4)}` : u.host;
  } catch {
    return '';
  }
}

export function alertWebhookFake(): boolean {
  return process.env.PULSE_ALERT_WEBHOOK_FAKE === '1' || process.env.PULSE_ALERT_WEBHOOK_FAKE === 'true';
}

/**
 * Valida la forma (https, largo) y, fuera del modo fake, que el host sea
 * público. Devuelve la URL normalizada o un código de error.
 */
export async function cleanAlertWebhookUrl(raw: string): Promise<{ url: string } | { error: 'invalid_webhook_url' | 'private_webhook_url' }> {
  const v = raw.trim();
  if (!v || v.length > ALERT_WEBHOOK_MAX) return { error: 'invalid_webhook_url' };
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return { error: 'invalid_webhook_url' };
  }
  if (u.protocol !== 'https:' || u.username || u.password) return { error: 'invalid_webhook_url' };
  if (alertWebhookFake()) return { url: u.toString() };
  try {
    await assertPublicUrl(u.toString());
  } catch (err) {
    return { error: err instanceof UnsafeUrlError && err.message === 'private_host' ? 'private_webhook_url' : 'invalid_webhook_url' };
  }
  return { url: u.toString() };
}

export interface AlertWebhookPayload {
  event: 'pulse.alert.fired' | 'pulse.alert.test';
  /** Una línea legible, en el idioma de quien creó la alerta. */
  text: string;
  alert: { id: string; name: string; condition: string; threshold: number; frequency: string };
  insight: { id: string; name: string; kind: 'trends' | 'funnel'; url: string };
  value: number | null;
  previous: number | null;
  sentAt: string;
}

/** El cuerpo según el destino. Slack y Discord muestran el texto con un link; el resto recibe todo. */
export function alertWebhookBody(kind: AlertWebhookKind, p: AlertWebhookPayload): Record<string, unknown> {
  if (kind === 'slack') {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return { text: `${esc(p.text)} <${p.insight.url}|${esc(p.insight.name || p.alert.name)}>` };
  }
  if (kind === 'discord') {
    // Sin menciones: un nombre de insight con @everyone no debe llamar a todo el canal.
    return { content: `${p.text}\n${p.insight.url}`.slice(0, 2000), allowed_mentions: { parse: [] } };
  }
  return { ...p };
}

export type AlertWebhookResult = { ok: true } | { ok: false; error: string };

interface FakeDelivery {
  url: string;
  body: Record<string, unknown>;
}
const fakeDeliveries: FakeDelivery[] = [];

/** Tests: lo que el modo fake habría enviado. */
export function fakeAlertWebhookDeliveries(): FakeDelivery[] {
  return fakeDeliveries;
}

/** Envía y nunca tira: devuelve el error corto para mostrarlo en la alerta. */
export async function postAlertWebhook(url: string, payload: AlertWebhookPayload): Promise<AlertWebhookResult> {
  const body = alertWebhookBody(alertWebhookKind(url), payload);
  if (alertWebhookFake()) {
    fakeDeliveries.push({ url, body });
    if (fakeDeliveries.length > 200) fakeDeliveries.splice(0, 50);
    return new URL(url).pathname.includes('/fail') ? { ok: false, error: 'http_500' } : { ok: true };
  }
  try {
    const res = await safeFetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'zerosoft-pulse-alerts' }, body: JSON.stringify(body) }, 10_000);
    await res.body?.cancel().catch(() => {});
    return res.ok ? { ok: true } : { ok: false, error: `http_${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof UnsafeUrlError ? 'invalid_url' : 'unreachable' };
  }
}
