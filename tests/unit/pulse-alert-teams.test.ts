import { describe, expect, it } from 'vitest';
import { alertWebhookBody, alertWebhookKind, type AlertWebhookPayload } from '@/lib/analytics/alert-webhook';

/** Alertas de Pulse a Microsoft Teams: se reconoce la URL y se manda una tarjeta adaptable. */
const WORKFLOWS = 'https://prod-12.westus.logic.azure.com:443/workflows/abc123/triggers/manual/paths/invoke?api-version=2016-06-01&sig=xyz';
const POWER_PLATFORM = 'https://default1234.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?sig=xyz';
const LEGACY = 'https://contoso.webhook.office.com/webhookb2/aaa@bbb/IncomingWebhook/ccc/ddd';

const payload: AlertWebhookPayload = {
  event: 'pulse.alert.fired',
  text: 'Alert: Signups. Value 3 on Signups',
  alert: { id: 'al_1', name: 'Signups', condition: 'above', threshold: 2, frequency: 'daily' },
  insight: { id: 'in_1', name: 'Signups', kind: 'trends', url: 'https://example.com/en/app/pulse/insights/in_1' },
  value: 3,
  previous: 1,
  sentAt: new Date(0).toISOString(),
};

describe('Pulse: alertas a Microsoft Teams', () => {
  it('reconoce Workflows (logic.azure.com y powerplatform.com) y el Incoming Webhook viejo', () => {
    expect(alertWebhookKind(WORKFLOWS)).toBe('teams');
    expect(alertWebhookKind(POWER_PLATFORM)).toBe('teams');
    expect(alertWebhookKind(LEGACY)).toBe('teams');
  });

  it('no confunde otros hosts ni caminos', () => {
    expect(alertWebhookKind('https://logic.azure.com.evil.test/workflows/x')).toBe('generic');
    expect(alertWebhookKind('https://prod-12.westus.logic.azure.com/other/x')).toBe('generic');
    expect(alertWebhookKind('https://evilwebhook.office.com/webhookb2/x')).toBe('generic');
    expect(alertWebhookKind('https://hooks.slack.com/services/T/B/C')).toBe('slack');
  });

  it('manda un mensaje con una tarjeta adaptable: el texto y un botón al insight', () => {
    const body = alertWebhookBody('teams', payload) as { type: string; attachments: Array<{ contentType: string; content: Record<string, unknown> }> };
    expect(body.type).toBe('message');
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
    expect(body.attachments[0].content).toMatchObject({
      type: 'AdaptiveCard',
      version: '1.4',
      body: [{ type: 'TextBlock', text: payload.text, wrap: true }],
      actions: [{ type: 'Action.OpenUrl', title: 'Signups', url: payload.insight.url }],
    });
  });
});
