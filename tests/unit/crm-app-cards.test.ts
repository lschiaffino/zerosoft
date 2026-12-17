import { createHmac } from 'crypto';
import http from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { sessionScope, setMemberVisibility } from '@/lib/crm-visibility';
import { setRecordLayoutConfig } from '@/lib/crm-record-layout';
import { defaultRecordLayout, sanitizeCustomCards, cleanAppCardUrl } from '@/lib/crm-record-layout-shared';
import { parseAppCardResponse, cleanAppCardProperty } from '@/lib/crm-app-cards-shared';
import { AppCardNotFound, appCardSecret, fetchAppCard, signAppCardRequest } from '@/lib/crm-app-cards';
import { makeUser } from './helpers';

describe('tarjetas de app: limpieza', () => {
  it('URL: solo http(s), sin credenciales, con tope de largo', () => {
    expect(cleanAppCardUrl('https://app.example.com/card?x=1')).toBe('https://app.example.com/card?x=1');
    expect(cleanAppCardUrl(' http://app.example.com ')).toBe('http://app.example.com/');
    expect(cleanAppCardUrl('javascript:alert(1)')).toBeNull();
    expect(cleanAppCardUrl('ftp://app.example.com')).toBeNull();
    expect(cleanAppCardUrl('https://user:pass@app.example.com')).toBeNull();
    expect(cleanAppCardUrl(`https://a.example.com/${'x'.repeat(600)}`)).toBeNull();
    expect(cleanAppCardUrl(42)).toBeNull();
  });

  it('las tarjetas de app guardan su URL (o null) en cualquier objeto; las demás no la llevan', () => {
    const cards = sanitizeCustomCards(
      'leads',
      [
        { id: 'card_aaaa1111', name: 'Billing', type: 'app', url: 'https://billing.example.com/card' },
        { id: 'card_bbbb2222', name: 'Broken', type: 'app', url: 'file:///etc/passwd' },
        { id: 'card_cccc3333', name: 'Props', type: 'properties', properties: ['name'], url: 'https://x.example.com' },
      ],
      new Set(),
    );
    expect(cards).toEqual([
      { id: 'card_aaaa1111', name: 'Billing', type: 'app', properties: [], reportId: null, url: 'https://billing.example.com/card' },
      { id: 'card_bbbb2222', name: 'Broken', type: 'app', properties: [], reportId: null, url: null },
      { id: 'card_cccc3333', name: 'Props', type: 'properties', properties: ['name'], reportId: null },
    ]);
  });

  it('la respuesta en formato de CRM card de HubSpot se limpia', () => {
    const out = parseAppCardResponse({
      results: [
        {
          objectId: 1,
          title: 'Invoice 42',
          link: 'https://billing.example.com/i/42',
          properties: [
            { label: 'Total', dataType: 'CURRENCY', value: '1200.5', currencyCode: 'eur' },
            { label: 'Due', dataType: 'DATE', value: 1798675200000 },
            { label: 'Status', dataType: 'STATUS', value: 'Overdue', optionType: 'DANGER' },
            { label: 'Paid', dataType: 'BOOLEAN', value: false },
            { label: 'Portal', dataType: 'LINK', value: 'https://billing.example.com', linkLabel: 'Open' },
            { label: 'Bad link', dataType: 'LINK', value: 'javascript:alert(1)' },
            { label: 'Contact', dataType: 'EMAIL', value: 'ap@example.com' },
            { label: 'Count', dataType: 'NUMBER', value: 'many' },
            { nothing: true },
          ],
        },
        { title: '', properties: [] },
        'junk',
        { title: 'Unsafe', link: 'javascript:alert(1)' },
      ],
      totalCount: 7,
      primaryAction: { type: 'IFRAME', uri: 'https://billing.example.com/new', label: 'New invoice' },
      allItemsLinkUrl: 'https://billing.example.com/all',
    });
    expect(out).not.toBeNull();
    expect(out!.results).toHaveLength(2);
    expect(out!.results[1]).toEqual({ title: 'Unsafe', link: null, properties: [] });
    const props = out!.results[0].properties;
    expect(props.map((p) => p.type)).toEqual(['CURRENCY', 'DATE', 'STATUS', 'BOOLEAN', 'LINK', 'STRING', 'EMAIL', 'STRING']);
    expect(props[0]).toEqual({ label: 'Total', type: 'CURRENCY', value: '1200.5', currency: 'EUR' });
    expect(props[1].value).toBe(new Date(1798675200000).toISOString());
    expect(props[2].tone).toBe('danger');
    expect(props[3].value).toBe('false');
    expect(props[4]).toEqual({ label: 'Portal', type: 'LINK', value: 'Open', href: 'https://billing.example.com/' });
    expect(props[5].href).toBeUndefined();
    expect(props[6].href).toBe('mailto:ap@example.com');
    expect(out!.total).toBe(7);
    expect(out!.primaryAction).toEqual({ label: 'New invoice', href: 'https://billing.example.com/new' });
    expect(out!.allItemsUrl).toBe('https://billing.example.com/all');
  });

  it('sin results (lista) no es una respuesta válida; los topes se respetan', () => {
    expect(parseAppCardResponse(null)).toBeNull();
    expect(parseAppCardResponse([])).toBeNull();
    expect(parseAppCardResponse({ results: 'x' })).toBeNull();
    const many = parseAppCardResponse({
      results: Array.from({ length: 30 }, (_, i) => ({ title: `T${i}`, properties: Array.from({ length: 40 }, () => ({ label: 'L', value: 'v'.repeat(900) })) })),
    });
    expect(many!.results).toHaveLength(10);
    expect(many!.results[0].properties).toHaveLength(20);
    expect(many!.results[0].properties[0].value).toHaveLength(500);
    expect(cleanAppCardProperty({ label: 'X', dataType: 'CURRENCY', value: 5 })).toEqual({ label: 'X', type: 'NUMBER', value: '5' });
  });
});

describe('tarjetas de app: pedido a la app', () => {
  let server: http.Server;
  let base = '';
  const seen: Array<{ url: string; signature: string; card: string }> = [];
  let reply: (url: URL) => { status: number; body: string } = () => ({ status: 200, body: '{"results":[]}' });

  beforeAll(async () => {
    process.env.ALLOW_PRIVATE_WEBHOOKS = 'true';
    server = http.createServer((req, res) => {
      const full = `${base}${req.url}`;
      seen.push({ url: full, signature: String(req.headers['zerosoft-signature'] ?? ''), card: String(req.headers['zerosoft-card'] ?? '') });
      const r = reply(new URL(full));
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(r.body);
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    delete process.env.ALLOW_PRIVATE_WEBHOOKS;
    await new Promise((ok) => server.close(ok));
  });

  async function setup() {
    const owner = await makeUser('ac-own');
    const m1 = await makeUser('ac-m1');
    const m2 = await makeUser('ac-m2');
    const team = await createTeam(owner.id, 'Sales');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const contact = await createContact(owner.id, { firstName: 'Ana', lastName: 'Diaz', email: `ana-${owner.id}@acme.io`, ownerId: m1.id });
    const pipeline = await createPipeline(owner.id, 'Sales');
    const stage = (await createStage(owner.id, pipeline.id, { name: 'New' }))!;
    const d = await createDeal(owner.id, { name: 'Big deal', pipelineId: pipeline.id, stageId: stage.id, ownerId: m1.id });
    if (!d.ok) throw new Error('deal');
    const asOwner = { id: owner.id, role: 'owner' as const, email: owner.email, actingUser: null };
    const asM1 = { id: owner.id, role: 'member' as const, email: owner.email, actingUser: { id: m1.id, email: m1.email } };
    const asM2 = { id: owner.id, role: 'member' as const, email: owner.email, actingUser: { id: m2.id, email: m2.email } };
    return { owner, m1, m2, contact, deal: d.deal, asOwner, asM1, asM2 };
  }

  async function placeCard(workspaceId: string, entity: 'contacts' | 'deals', card: Record<string, unknown>) {
    const layout = defaultRecordLayout(entity);
    await setRecordLayoutConfig(workspaceId, entity, {
      default: { ...layout, customCards: [card], right: [...layout.right, card.id as string] },
      views: [],
    });
  }

  it('manda un GET firmado con el registro y la persona, y devuelve lo que contesta la app', async () => {
    const w = await setup();
    const card = { id: 'card_bill0001', name: 'Billing', type: 'app', url: `${base}/card?token=keep` };
    await placeCard(w.owner.id, 'contacts', card);
    reply = () => ({ status: 200, body: JSON.stringify({ results: [{ title: 'Invoice 1', properties: [{ label: 'Total', dataType: 'NUMBER', value: 10 }] }] }) });
    seen.length = 0;
    const r = await fetchAppCard(w.asM1, await sessionScope(w.asM1), 'contacts', w.contact.id, card.id);
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.content.results[0].title).toBe('Invoice 1');
    expect(seen).toHaveLength(1);
    const url = new URL(seen[0].url);
    expect(url.searchParams.get('token')).toBe('keep');
    expect(url.searchParams.get('associatedObjectType')).toBe('CONTACT');
    expect(url.searchParams.get('associatedObjectId')).toBe(w.contact.id);
    expect(url.searchParams.get('portalId')).toBe(w.owner.id);
    expect(url.searchParams.get('userId')).toBe(w.m1.id);
    expect(url.searchParams.get('userEmail')).toBe(w.m1.email);
    expect(url.searchParams.get('email')).toBe(`ana-${w.owner.id}@acme.io`);
    expect(url.searchParams.get('firstname')).toBe('Ana');
    expect(seen[0].card).toBe(card.id);
    // La firma se verifica con el secreto de la tarjeta, sobre `${t}.${url}`.
    const secret = await appCardSecret(w.owner.id, card.id);
    expect(secret).toMatch(/^zsac_/);
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(seen[0].signature)!;
    expect(v1).toBe(createHmac('sha256', secret).update(`${t}.${seen[0].url}`).digest('hex'));
    expect(signAppCardRequest(secret, seen[0].url, Number(t))).toBe(seen[0].signature);
  });

  it('el secreto se mantiene hasta que se cambia', async () => {
    const w = await setup();
    const a = await appCardSecret(w.owner.id, 'card_keep0001');
    expect(await appCardSecret(w.owner.id, 'card_keep0001')).toBe(a);
    const b = await appCardSecret(w.owner.id, 'card_keep0001', { rotate: true });
    expect(b).not.toBe(a);
    expect(await appCardSecret(w.owner.id, 'card_keep0001')).toBe(b);
    // Otro workspace con el mismo id de tarjeta tiene el suyo.
    const other = await makeUser('ac-other');
    expect(await appCardSecret(other.id, 'card_keep0001')).not.toBe(b);
  });

  it('errores de la app: http, formato, sin URL', async () => {
    const w = await setup();
    const card = { id: 'card_err00001', name: 'Err', type: 'app', url: `${base}/err` };
    await placeCard(w.owner.id, 'deals', card);
    const scope = await sessionScope(w.asOwner);
    reply = () => ({ status: 500, body: 'boom' });
    expect(await fetchAppCard(w.asOwner, scope, 'deals', w.deal.id, card.id)).toEqual({ kind: 'error', code: 'http_error', status: 500 });
    reply = () => ({ status: 200, body: 'not json' });
    expect(await fetchAppCard(w.asOwner, scope, 'deals', w.deal.id, card.id)).toEqual({ kind: 'error', code: 'bad_response' });
    reply = () => ({ status: 200, body: '{"items":[]}' });
    expect(await fetchAppCard(w.asOwner, scope, 'deals', w.deal.id, card.id)).toEqual({ kind: 'error', code: 'bad_response' });
    // El deal manda su nombre como dealname.
    reply = (u) => ({ status: 200, body: JSON.stringify({ results: [{ title: u.searchParams.get('dealname') }] }) });
    const ok = await fetchAppCard(w.asOwner, scope, 'deals', w.deal.id, card.id);
    expect(ok.kind === 'ok' && ok.content.results[0].title).toBe('Big deal');
    await placeCard(w.owner.id, 'deals', { ...card, url: '' });
    expect(await fetchAppCard(w.asOwner, scope, 'deals', w.deal.id, card.id)).toEqual({ kind: 'error', code: 'not_configured' });
  });

  it('no existe para quien no ve el registro, ni si la tarjeta no está en su vista', async () => {
    const w = await setup();
    const card = { id: 'card_vis00001', name: 'Vis', type: 'app', url: `${base}/vis` };
    await placeCard(w.owner.id, 'contacts', card);
    await setMemberVisibility(w.owner.id, 'mine');
    seen.length = 0;
    await expect(fetchAppCard(w.asM2, await sessionScope(w.asM2), 'contacts', w.contact.id, card.id)).rejects.toBeInstanceOf(AppCardNotFound);
    await expect(fetchAppCard(w.asOwner, await sessionScope(w.asOwner), 'contacts', w.contact.id, 'card_nope0001')).rejects.toBeInstanceOf(AppCardNotFound);
    // Otro workspace no llega al registro.
    const other = await makeUser('ac-x');
    const asOther = { id: other.id, role: 'owner' as const, email: other.email, actingUser: null };
    await placeCard(other.id, 'contacts', card);
    await expect(fetchAppCard(asOther, await sessionScope(asOther), 'contacts', w.contact.id, card.id)).rejects.toBeInstanceOf(AppCardNotFound);
    expect(seen).toHaveLength(0);
  });
});
