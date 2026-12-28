/**
 * Entrega de alertas de Pulse a un webhook: un Incoming Webhook de Slack, un
 * webhook de Discord, un webhook de Microsoft Teams (Workflows o el Incoming
 * Webhook viejo) o cualquier URL que reciba JSON (Zapier, Make, un servidor
 * propio). Una URL por alerta, guardada cifrada; al
 * cliente solo llega el tipo y una pista enmascarada.
 *
 * Con PULSE_ALERT_WEBHOOK_FAKE=1 nada sale a internet: las entregas quedan en
 * memoria y una URL cuyo camino tiene "/fail" responde 500.
 * Server-only (safeFetch usa dns/http).
 */
import { safeFetch, UnsafeUrlError, assertPublicUrl } from '../safe-fetch';

export type AlertWebhookKind = 'slack' | 'discord' | 'teams' | 'generic';

export const ALERT_WEBHOOK_MAX = 1000;

/**
 * Qué formato espera la URL: Slack, Discord y Teams tienen el suyo; el resto
 * recibe el JSON completo. Teams: el disparador "When a Teams webhook request
 * is received" de Workflows (Power Automate, en logic.azure.com o en
 * environment.api.powerplatform.com) y el Incoming Webhook viejo
 * (webhook.office.com).
 */
export function alertWebhookKind(raw: string): AlertWebhookKind {
  try {
    const u = new URL(raw);
    if (u.hostname === 'hooks.slack.com') return 'slack';
    if (/^(?:canary\.|ptb\.)?discord(?:app)?\.com$/.test(u.hostname) && u.pathname.startsWith('/api/webhooks/')) return 'discord';
    if ((u.hostname.endsWith('.logic.azure.com') || u.hostname.endsWith('.api.powerplatform.com')) && u.pathname.includes('/workflows/')) return 'teams';
    if ((u.hostname === 'webhook.office.com' || u.hostname.endsWith('.webhook.office.com')) && u.pathname.startsWith('/webhookb2/')) return 'teams';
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

/** El cuerpo según el destino. Slack, Discord y Teams muestran el texto con un link; el resto recibe todo. */
export function alertWebhookBody(kind: AlertWebhookKind, p: AlertWebhookPayload): Record<string, unknown> {
  if (kind === 'slack') {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return { text: `${esc(p.text)} <${p.insight.url}|${esc(p.insight.name || p.alert.name)}>` };
  }
  if (kind === 'discord') {
    // Sin menciones: un nombre de insight con @everyone no debe llamar a todo el canal.
    return { content: `${p.text}\n${p.insight.url}`.slice(0, 2000), allowed_mentions: { parse: [] } };
  }
  if (kind === 'teams') {
    // Tarjeta adaptable dentro de un mensaje: es lo que publica la plantilla de Workflows
    // ("Post to a channel when a webhook request is received") y lo que acepta el Incoming Webhook.
    return {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [{ type: 'TextBlock', text: p.text.slice(0, 2000), wrap: true }],
            actions: [{ type: 'Action.OpenUrl', title: (p.insight.name || p.alert.name).slice(0, 100), url: p.insight.url }],
          },
        },
      ],
    };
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
