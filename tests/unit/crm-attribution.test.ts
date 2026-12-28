import { describe, expect, it } from 'vitest';
import { createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { createForm, submitForm } from '@/lib/crm-forms';
import type { FormField } from '@/lib/crm-forms-schema';
import { attribute, attributionReport, modelsFor, modelWeights, sortRows, touchChannel } from '@/lib/crm-attribution';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const uid = () => crypto.randomUUID().slice(0, 6);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const at = (day: number) => `2026-11-${String(day).padStart(2, '0')} 12:00:00`;

describe('atribución: canales', () => {
  it('clasifica por utm, gclid/fbclid y referrer', () => {
    expect(touchChannel({ utm_medium: 'cpc', utm_source: 'google' }, '')).toBe('ads');
    expect(touchChannel({ gclid: 'x' }, '')).toBe('ads');
    expect(touchChannel({ utm_medium: 'email' }, '')).toBe('email');
    expect(touchChannel({ utm_source: 'linkedin' }, '')).toBe('social');
    expect(touchChannel({ fbclid: 'x' }, '')).toBe('social');
    expect(touchChannel({ utm_source: 'google' }, '')).toBe('organic');
    expect(touchChannel({ utm_source: 'partner-site' }, '')).toBe('other');
    expect(touchChannel({}, 'https://www.google.com/', 'https://acme.test/p')).toBe('organic');
    expect(touchChannel({}, 'https://t.co/abc', 'https://acme.test/p')).toBe('social');
    expect(touchChannel({}, 'https://blog.example.org/post', 'https://acme.test/p')).toBe('referral');
    expect(touchChannel({}, 'https://acme.test/home', 'https://acme.test/p')).toBe('direct');
    expect(touchChannel({}, '')).toBe('direct');
  });
});

describe('atribución: modelos', () => {
  const touches = [{ at: at(1) }, { at: at(8) }, { at: at(15) }];
  it('cada modelo reparte 1 entre los toques', () => {
    for (const m of ['first', 'last', 'linear', 'u_shaped', 'w_shaped', 'full_path', 'time_decay'] as const) {
      expect(sum(modelWeights(m, touches, at(15)))).toBeCloseTo(1, 9);
    }
    expect(modelWeights('first', touches, at(15))).toEqual([1, 0, 0]);
    expect(modelWeights('last', touches, at(15))).toEqual([0, 0, 1]);
    expect(modelWeights('u_shaped', touches, at(15))).toEqual([0.4, 0.2, 0.4]);
    expect(modelWeights('u_shaped', touches.slice(0, 2), at(15))).toEqual([0.5, 0.5]);
    // Vida media de 7 días: 1/4, 1/2 y 1, normalizados.
    const td = modelWeights('time_decay', touches, at(15));
    expect(td[0]).toBeCloseTo(0.25 / 1.75, 9);
    expect(td[2]).toBeCloseTo(1 / 1.75, 9);
  });

  it('en W y de recorrido completo: 30 % o 22,5 % a cada hito y 10 % al resto', () => {
    const five = [1, 3, 5, 8, 12].map((d) => ({ at: at(d) }));
    // Lead creado el día 3 (su toque es el 2º), deal creado el día 8 (el 4º), ganado el 12 (el 5º).
    const ms = { lead: at(3), deal: at(8), won: at(12) };
    const w = modelWeights('w_shaped', five, at(12), ms);
    [0.3, 0.3, 0.1 / 2, 0.3, 0.1 / 2].forEach((x, i) => expect(w[i]).toBeCloseTo(x, 9));
    const full = modelWeights('full_path', five, at(12), ms);
    [0.225, 0.225, 0.1, 0.225, 0.225].forEach((x, i) => expect(full[i]).toBeCloseTo(x, 9));
    // Un toque que es dos hitos suma las dos partes; sin otros toques se normaliza.
    const two = modelWeights('w_shaped', [{ at: at(1) }, { at: at(5) }], at(5), { lead: at(1), deal: at(5) });
    expect(two[0]).toBeCloseTo(2 / 3, 9);
    expect(two[1]).toBeCloseTo(1 / 3, 9);
    // Un hito sin toque antes (el lead se creó antes del primer envío) no reparte nada.
    const early = modelWeights('w_shaped', [{ at: at(5) }, { at: at(6) }, { at: at(7) }], at(7), { lead: at(1), deal: at(7) });
    [0.3 / 0.7, 0.1 / 0.7, 0.3 / 0.7].forEach((x, i) => expect(early[i]).toBeCloseTo(x, 9));
    for (const xs of [w, full, two, early]) expect(sum(xs)).toBeCloseTo(1, 9);
  });

  it('cada reporte tiene sus modelos: en W desde deals, recorrido completo solo en revenue', () => {
    expect(modelsFor('contact')).toEqual(['first', 'last', 'linear', 'u_shaped', 'time_decay']);
    expect(modelsFor('deal')).toContain('w_shaped');
    expect(modelsFor('deal')).not.toContain('full_path');
    expect(modelsFor('revenue')).toEqual(expect.arrayContaining(['w_shaped', 'full_path']));
  });

  it('suma el crédito y el monto por dimensión y ordena por el modelo elegido', () => {
    const t = (day: number, channel: string, campaign = '') => ({ at: at(day), channel, campaign, formId: '', formName: '', tracked: true });
    const rows = attribute(
      [
        { at: at(10), value: 1000, touches: [t(1, 'social', 'launch'), t(9, 'ads', 'retarget')] },
        { at: at(10), value: 0, touches: [t(2, 'ads', 'retarget')] },
      ],
      'channel',
    );
    const ads = rows.find((r) => r.key === 'ads')!;
    const social = rows.find((r) => r.key === 'social')!;
    expect(ads.credit.first).toBe(1);
    expect(ads.credit.last).toBe(2);
    expect(social.credit.linear).toBe(0.5);
    expect(social.value.first).toBe(1000);
    expect(ads.value.last).toBe(1000);
    expect(sortRows(rows, 'first', true).map((r) => r.key)).toEqual(['social', 'ads']);
    expect(sortRows(rows, 'last', false).map((r) => r.key)).toEqual(['ads', 'social']);
  });
});

describe('atribución: reporte sobre la base', () => {
  async function setup() {
    const u = await makeUser('attr');
    const fields: FormField[] = [{ id: 'email', type: 'email', label: 'Email', property: 'email', required: true }];
    const form = await createForm(u.id, { name: 'Demo request', fields, settings: { minSubmitSeconds: 0, updateExisting: true } });
    return { u, form };
  }

  it('contactos: los envíos de formulario cuentan; sin envíos, el origen del registro', async () => {
    const { u, form } = await setup();
    const email = `a-${uid()}@attr.test`;
    const res = await submitForm(form.token, {
      values: { email },
      elapsedMs: 9000,
      utm: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring' },
    });
    expect(res).toMatchObject({ ok: true, created: true });
    await createContact(u.id, { firstName: 'Manual', email: `m-${uid()}@attr.test`, source: 'event' });

    const today = new Date().toISOString().slice(0, 10);
    const byChannel = await attributionReport(u.id, { type: 'contact', dimension: 'channel', from: today, to: today });
    expect(byChannel.conversions).toBe(2);
    expect(byChannel.tracked).toBe(1);
    expect(Object.fromEntries(byChannel.rows.map((r) => [r.key, r.credit.linear]))).toEqual({ ads: 1, event: 1 });

    const byCampaign = await attributionReport(u.id, { type: 'contact', dimension: 'campaign', from: today, to: today });
    expect(Object.fromEntries(byCampaign.rows.map((r) => [r.key, r.credit.first]))).toEqual({ spring: 1, '': 1 });

    const byForm = await attributionReport(u.id, { type: 'contact', dimension: 'form', from: today, to: today });
    expect(byForm.rows.find((r) => r.key === form.id)).toMatchObject({ label: 'Demo request' });
  });

  it('revenue: el monto del deal ganado se reparte entre los envíos de sus contactos', async () => {
    const { u, form } = await setup();
    const email = `r-${uid()}@attr.test`;
    await submitForm(form.token, { values: { email }, elapsedMs: 9000, utm: { utm_source: 'newsletter', utm_medium: 'email' } });
    await submitForm(form.token, { values: { email }, elapsedMs: 9000, utm: { utm_source: 'facebook', utm_medium: 'paid' } });
    const db = getDb();
    const contact = (await db.prepare('SELECT id FROM crm_contacts WHERE user_id = ? AND email = ?').get(u.id, email)) as { id: string };
    const subs = (await db.prepare('SELECT id, utm FROM crm_form_submissions WHERE contact_id = ?').all(contact.id)) as Array<{ id: string; utm: string }>;
    expect(subs).toHaveLength(2);
    // Los dos envíos caen en el mismo segundo y el id es un uuid al azar: no
    // hay orden de inserción confiable, así que cada uno se busca por su utm.
    const bySource = (source: string) => subs.find((s) => (JSON.parse(s.utm) as Record<string, string>).utm_source === source)!.id;
    // Orden claro: el email primero, el anuncio 7 días después.
    await db.prepare("UPDATE crm_form_submissions SET created_at = datetime('now', '-10 days') WHERE id = ?").run(bySource('newsletter'));
    await db.prepare("UPDATE crm_form_submissions SET created_at = datetime('now', '-3 days') WHERE id = ?").run(bySource('facebook'));
    // El contacto (el lead) nació con el primer envío.
    await db.prepare("UPDATE crm_contacts SET created_at = datetime('now', '-10 days') WHERE id = ?").run(contact.id);

    const p = await createPipeline(u.id, `P ${uid()}`);
    const won = (await createStage(u.id, p.id, { name: 'Won', probability: 100 }))!;
    await db.prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won.id);
    const deal = await createDeal(u.id, { pipelineId: p.id, stageId: won.id, name: 'Big one', amount: 1000, contactIds: [contact.id] });
    expect(deal.ok).toBe(true);
    if (!deal.ok) return;
    await db.prepare("UPDATE crm_deals SET closed_at = datetime('now') WHERE id = ?").run(deal.deal.id);

    const today = new Date().toISOString().slice(0, 10);
    const r = await attributionReport(u.id, { type: 'revenue', dimension: 'channel', from: today, to: today });
    expect(r.conversions).toBe(1);
    expect(r.totalValue).toBe(1000);
    const email_ = r.rows.find((x) => x.key === 'email')!;
    const ads = r.rows.find((x) => x.key === 'ads')!;
    expect(email_.value.first).toBe(1000);
    expect(ads.value.last).toBe(1000);
    expect(email_.value.linear).toBe(500);
    expect(ads.value.time_decay).toBeGreaterThan(email_.value.time_decay);
    // En W: el email es el primer toque y el de la creación del lead (60 %), el anuncio el de la creación del deal (30 %).
    expect(r.models).toEqual(modelsFor('revenue'));
    expect(email_.value.w_shaped).toBeCloseTo(1000 * (0.6 / 0.9), 6);
    expect(ads.value.w_shaped).toBeCloseTo(1000 * (0.3 / 0.9), 6);
    // Recorrido completo: además el cierre ganado va al anuncio, mitad y mitad.
    expect(email_.value.full_path).toBeCloseTo(500, 6);
    expect(ads.value.full_path).toBeCloseTo(500, 6);
    // Contactos no tienen los modelos con hitos de deal.
    expect((await attributionReport(u.id, { type: 'contact', dimension: 'channel', from: today, to: today })).models).not.toContain('w_shaped');

    // Otro workspace no ve nada.
    const other = await makeUser('attr-other');
    expect((await attributionReport(other.id, { type: 'revenue', dimension: 'channel', from: today, to: today })).conversions).toBe(0);
  });
});
