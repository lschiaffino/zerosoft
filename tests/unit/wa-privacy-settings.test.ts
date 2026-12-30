/**
 * WhatsApp › Privacidad de una línea o una cuenta (lib/wa-privacy-settings.ts): qué acepta del navegador, cómo se
 * lee la respuesta de Evolution, que al cambiar uno se mandan los seis con los demás como estaban, y los errores
 * del proveedor. Sin datos reales.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evolutionProvider, parseEvolutionFullPrivacy } from '@/lib/groups-provider-bridge';
import { fakeProvider, resetFakeProvider } from '@/lib/groups-provider-fake';
import { ProviderError, type FetchLike, type FullPrivacySettings, type GroupsProvider } from '@/lib/groups-provider';
import { WaPrivacyError, cleanPrivacyPatch, readPrivacy, savePrivacy } from '@/lib/wa-privacy-settings';

const DEFAULTS: FullPrivacySettings = { last: 'all', online: 'all', profile: 'all', status: 'all', groupadd: 'all', readreceipts: 'all' };

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function stub(current: FullPrivacySettings | null, opts: { failRead?: unknown; failWrite?: unknown } = {}) {
  const sent: FullPrivacySettings[] = [];
  const p = {
    kind: 'evolution',
    caps: {},
    fullPrivacy: async () => {
      if (opts.failRead) throw opts.failRead;
      return current;
    },
    updatePrivacy: async (s: FullPrivacySettings) => {
      if (opts.failWrite) throw opts.failWrite;
      sent.push(s);
    },
  } as unknown as GroupsProvider;
  return { p, sent };
}

async function code(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'ok';
  } catch (err) {
    return err instanceof WaPrivacyError ? `${err.code}:${err.status}` : 'other';
  }
}

describe('cleanPrivacyPatch', () => {
  it('acepta uno o más campos con un valor que WhatsApp ofrece', () => {
    expect(cleanPrivacyPatch({ last: 'none' })).toEqual({ last: 'none' });
    expect(cleanPrivacyPatch({ online: 'match_last_seen', readreceipts: 'none', groupadd: 'contacts' })).toEqual({ online: 'match_last_seen', readreceipts: 'none', groupadd: 'contacts' });
  });

  it('rechaza lo que no se puede elegir desde acá', () => {
    for (const bad of [{}, null, 'x', [], { groupadd: 'none' }, { last: 'contact_blacklist' }, { online: 'contacts' }, { readreceipts: 'contacts' }, { nope: 'all' }, { last: 1 }]) {
      expect(() => cleanPrivacyPatch(bad), JSON.stringify(bad)).toThrow(WaPrivacyError);
    }
  });
});

describe('parseEvolutionFullPrivacy', () => {
  it('lee los seis, también envueltos', () => {
    const raw = { readreceipts: 'none', profile: 'contacts', status: 'contact_blacklist', online: 'match_last_seen', last: 'none', groupadd: 'contacts' };
    const want = { readreceipts: 'none', profile: 'contacts', status: 'contact_blacklist', online: 'match_last_seen', last: 'none', groupadd: 'contacts' };
    expect(parseEvolutionFullPrivacy(raw)).toEqual(want);
    expect(parseEvolutionFullPrivacy({ privacySettings: raw })).toEqual(want);
    expect(parseEvolutionFullPrivacy({ data: { ...raw, last: 'NONE' } })).toEqual(want);
  });

  it('si falta uno o no se conoce, null (cambiar pisaría lo que no se leyó)', () => {
    expect(parseEvolutionFullPrivacy({ readreceipts: 'all' })).toBeNull();
    expect(parseEvolutionFullPrivacy({ ...DEFAULTS, groupadd: 'none' })).toBeNull();
    expect(parseEvolutionFullPrivacy({ ...DEFAULTS, online: 'contacts' })).toBeNull();
    expect(parseEvolutionFullPrivacy(null)).toBeNull();
    expect(parseEvolutionFullPrivacy('x')).toBeNull();
  });
});

describe('Evolution', () => {
  it('lee de /chat/fetchPrivacySettings y cambia con los seis en /chat/updatePrivacySettings', async () => {
    const calls: Array<{ url: string; method: string; body: string }> = [];
    const f: FetchLike = async (url, init) => {
      calls.push({ url, method: init?.method ?? 'GET', body: String(init?.body ?? '') });
      const body = url.includes('fetchPrivacySettings') ? JSON.stringify({ ...DEFAULTS, status: 'contact_blacklist' }) : '{}';
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'lin1' }, { fetch: f });
    const out = await savePrivacy(p, { last: 'contacts' });
    expect(out).toEqual({ ...DEFAULTS, status: 'contact_blacklist', last: 'contacts' });
    expect(calls[0]).toMatchObject({ url: 'https://evo.example.com/chat/fetchPrivacySettings/lin1', method: 'GET' });
    expect(calls[1]).toMatchObject({ url: 'https://evo.example.com/chat/updatePrivacySettings/lin1', method: 'POST' });
    // "Excepto…" puesto en el teléfono se manda tal cual estaba.
    expect(JSON.parse(calls[1].body)).toEqual({ ...DEFAULTS, status: 'contact_blacklist', last: 'contacts' });
  });
});

describe('savePrivacy y readPrivacy', () => {
  it('manda todo con lo pedido cambiado', async () => {
    const { p, sent } = stub({ ...DEFAULTS, profile: 'contacts' });
    expect(await savePrivacy(p, { readreceipts: 'none' })).toEqual({ ...DEFAULTS, profile: 'contacts', readreceipts: 'none' });
    expect(sent).toEqual([{ ...DEFAULTS, profile: 'contacts', readreceipts: 'none' }]);
  });

  it('si no cambia nada, no manda', async () => {
    const { p, sent } = stub(DEFAULTS);
    expect(await savePrivacy(p, { last: 'all' })).toEqual(DEFAULTS);
    expect(sent).toEqual([]);
  });

  it('sin la privacidad actual no cambia nada', async () => {
    const { p, sent } = stub(null);
    expect(await code(() => savePrivacy(p, { last: 'none' }))).toBe('unknown_current:502');
    expect(sent).toEqual([]);
  });

  it('traduce los errores del proveedor', async () => {
    expect(await code(() => readPrivacy(stub(DEFAULTS, { failRead: new ProviderError('not_connected') }).p))).toBe('not_connected:409');
    expect(await code(() => savePrivacy(stub(DEFAULTS, { failWrite: new ProviderError('unreachable') }).p, { last: 'none' }))).toBe('send_failed:502');
    expect(await code(() => readPrivacy({ kind: 'waha', caps: {} } as unknown as GroupsProvider))).toBe('unsupported:400');
  });

  it('el falso guarda lo que se cambia y lo devuelve al leer', async () => {
    const p = fakeProvider('privacy-unit', { instantConnect: true });
    await p.connect('http://localhost/webhook');
    expect(await readPrivacy(p)).toEqual(DEFAULTS);
    await savePrivacy(p, { last: 'none', online: 'match_last_seen' });
    await savePrivacy(p, { readreceipts: 'none' });
    expect(await readPrivacy(p)).toEqual({ ...DEFAULTS, last: 'none', online: 'match_last_seen', readreceipts: 'none' });
    // Las confirmaciones son las mismas que lee lib/wa-privacy.ts.
    expect(await p.privacySettings!()).toEqual({ readReceipts: 'none' });
  });
});
