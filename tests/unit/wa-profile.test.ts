/**
 * Lines e Inbox: el perfil de WhatsApp de una línea o de un número (foto, nombre e info), como Ajustes › Perfil de
 * WhatsApp Web (lib/wa-profile.ts). Lo que se valida, lo que se le pide a cada servidor (Evolution y WAHA), y quién
 * puede leerlo y cambiarlo por las rutas de cada app. Proveedor falso y números inventados: nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { connectNumber, createNumber, getNumberRowById } from '@/lib/groups';
import type { FetchLike } from '@/lib/groups-provider';
import { evolutionProvider, parseEvolutionOwnProfile, wahaProvider } from '@/lib/groups-provider-bridge';
import { FAKE_OWN_PROFILE, fakeProvider, resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { PROFILE_ABOUT_MAX, PROFILE_NAME_MAX, WaProfileError, cleanProfilePatch, pictureDataUrl, readOwnProfile, saveOwnProfile } from '@/lib/wa-profile';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const lines = await import('@/app/api/groups/profile/route');
const inbox = await import('@/app/api/inbox/whatsapp/profile/route');

const LINE_PHONE = '5490000000700';
/** Un JPEG cualquiera en base64 (la validación mira el formato, no la imagen). */
const JPEG_B64 = Buffer.from('fake-jpeg-bytes').toString('base64');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
});

function liveFake(key: string) {
  const fake = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(key);
  if (fake) fake.connectedAt = Date.now() - 5000;
}

async function line(ws: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name: 'Ventas' });
  await connectNumber(ws, n.id);
  liveFake(n.id);
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(LINE_PHONE, n.id);
  return (await getNumberRowById(n.id))!;
}

describe('lo que se valida (puro)', () => {
  it('nombre: sin espacios de más, no vacío y hasta 25 caracteres (un emoji cuenta uno)', () => {
    expect(cleanProfilePatch({ name: '  Ventas   Norte ' })).toEqual({ name: 'Ventas Norte' });
    expect(() => cleanProfilePatch({ name: '   ' })).toThrow(WaProfileError);
    expect(() => cleanProfilePatch({ name: 'x'.repeat(PROFILE_NAME_MAX + 1) })).toThrow('too_long');
    expect(cleanProfilePatch({ name: '😀'.repeat(PROFILE_NAME_MAX) }).name).toBe('😀'.repeat(PROFILE_NAME_MAX));
    expect(() => cleanProfilePatch({ name: 3 })).toThrow('invalid_input');
  });

  it('info: un renglón, puede quedar vacía, hasta 139 caracteres', () => {
    expect(cleanProfilePatch({ about: 'Hola\nqué tal' })).toEqual({ about: 'Hola qué tal' });
    expect(cleanProfilePatch({ about: '' })).toEqual({ about: '' });
    expect(() => cleanProfilePatch({ about: 'y'.repeat(PROFILE_ABOUT_MAX + 1) })).toThrow('too_long');
  });

  it('foto: base64 de una imagen JPEG, PNG o WebP; null la saca; nada más pasa', () => {
    expect(cleanProfilePatch({ picture: { data: JPEG_B64, mimetype: 'image/jpeg' } })).toEqual({ picture: { data: JPEG_B64, mimetype: 'image/jpeg' } });
    expect(cleanProfilePatch({ picture: { data: `data:image/jpeg;base64,${JPEG_B64}`, mimetype: 'image/jpeg' } }).picture).toEqual({ data: JPEG_B64, mimetype: 'image/jpeg' });
    expect(cleanProfilePatch({ picture: null })).toEqual({ picture: null });
    expect(() => cleanProfilePatch({ picture: { data: JPEG_B64, mimetype: 'image/gif' } })).toThrow('invalid_image');
    expect(() => cleanProfilePatch({ picture: { data: 'no es base64!', mimetype: 'image/jpeg' } })).toThrow('invalid_image');
    expect(() => cleanProfilePatch({ picture: { data: 'A'.repeat(1_600_000), mimetype: 'image/jpeg' } })).toThrow('invalid_image');
    expect(() => cleanProfilePatch({})).toThrow('invalid_input');
    expect(() => cleanProfilePatch(null)).toThrow('invalid_input');
  });

  it('la foto que se muestra: data URL de imagen tal cual, una https se baja, lo demás queda vacío', async () => {
    expect(await pictureDataUrl('')).toBe('');
    expect(await pictureDataUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(await pictureDataUrl('data:text/html;base64,AAAA')).toBe('');
    expect(await pictureDataUrl('http://inseguro.example.com/a.jpg')).toBe('');
    const ok = vi.fn(async () => new Response(Buffer.from('img'), { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    expect(await pictureDataUrl('https://pps.whatsapp.net/a.jpg', ok as never)).toBe(`data:image/jpeg;base64,${Buffer.from('img').toString('base64')}`);
    const html = vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect(await pictureDataUrl('https://pps.whatsapp.net/a.jpg', html as never)).toBe('');
    const down = vi.fn(async () => {
      throw new Error('down');
    });
    expect(await pictureDataUrl('https://pps.whatsapp.net/a.jpg', down as never)).toBe('');
  });
});

describe('lo que se le pide a cada servidor', () => {
  function recorder(reply: (url: string) => unknown) {
    const calls: Array<{ url: string; method: string; body: string }> = [];
    const f: FetchLike = async (url, init) => {
      calls.push({ url, method: init?.method ?? 'GET', body: String(init?.body ?? '') });
      return new Response(JSON.stringify(reply(url) ?? {}), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    return { calls, f };
  }

  it('Evolution: nombre y foto de la instancia, la info del perfil propio; cambiar usa sus rutas de perfil', async () => {
    const { calls, f } = recorder((url) =>
      url.includes('fetchInstances')
        ? [{ profileName: 'Ventas', profilePicUrl: 'https://pps.whatsapp.net/v/me.jpg' }]
        : url.includes('fetchProfile')
          ? { status: { status: 'Atendemos de 9 a 18', setAt: '2026-01-01' } }
          : {},
    );
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'lin1' }, { fetch: f });
    expect(await p.ownProfile!(LINE_PHONE)).toEqual({ name: 'Ventas', about: 'Atendemos de 9 a 18', pictureUrl: 'https://pps.whatsapp.net/v/me.jpg' });
    expect(calls.map((c) => c.url)).toEqual(['https://evo.example.com/instance/fetchInstances?instanceName=lin1', 'https://evo.example.com/chat/fetchProfile/lin1']);
    expect(JSON.parse(calls[1].body)).toEqual({ number: LINE_PHONE });

    calls.length = 0;
    await p.updateOwnProfile!({ name: 'Ventas Norte', about: '', picture: { data: JPEG_B64, mimetype: 'image/jpeg' } });
    expect(calls.map((c) => [c.method, c.url.replace('https://evo.example.com', '')])).toEqual([
      ['POST', '/chat/updateProfileName/lin1'],
      ['POST', '/chat/updateProfileStatus/lin1'],
      ['POST', '/chat/updateProfilePicture/lin1'],
    ]);
    expect(calls.map((c) => JSON.parse(c.body))).toEqual([{ name: 'Ventas Norte' }, { status: '' }, { picture: JPEG_B64 }]);

    calls.length = 0;
    await p.updateOwnProfile!({ picture: null });
    expect(calls).toEqual([{ url: 'https://evo.example.com/chat/removeProfilePicture/lin1', method: 'DELETE', body: expect.any(String) }]);
  });

  it('Evolution: lo que no viene queda vacío (y nunca una foto que no sea https)', () => {
    expect(parseEvolutionOwnProfile(undefined, null)).toEqual({ name: '', about: '', pictureUrl: '' });
    expect(parseEvolutionOwnProfile({ instance: { profileName: 'Uno', profilePictureUrl: 'http://x/a.jpg' } }, { status: 'Hola' })).toEqual({ name: 'Uno', about: 'Hola', pictureUrl: '' });
  });

  it('WAHA: /profile para leer y PUT o DELETE de nombre, estado y foto para cambiar', async () => {
    const { calls, f } = recorder((url) => (url.endsWith('/profile') ? { id: `${LINE_PHONE}@c.us`, name: 'Soporte', picture: 'https://pps.whatsapp.net/v/s.jpg' } : url.includes('/contacts/about') ? { about: 'Disponible' } : {}));
    const p = wahaProvider({ baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'default' }, { fetch: f });
    expect(await p.ownProfile!(LINE_PHONE)).toEqual({ name: 'Soporte', about: 'Disponible', pictureUrl: 'https://pps.whatsapp.net/v/s.jpg' });
    calls.length = 0;
    await p.updateOwnProfile!({ name: 'Soporte 2', about: 'Hola', picture: { data: JPEG_B64, mimetype: 'image/jpeg' } });
    expect(calls.map((c) => [c.method, c.url.replace('https://waha.example.com', '')])).toEqual([
      ['PUT', '/api/default/profile/name'],
      ['PUT', '/api/default/profile/status'],
      ['PUT', '/api/default/profile/picture'],
    ]);
    expect(JSON.parse(calls[2].body)).toEqual({ file: { mimetype: 'image/jpeg', filename: 'profile.jpg', data: JPEG_B64 } });
    calls.length = 0;
    await p.updateOwnProfile!({ picture: null });
    expect(calls.map((c) => [c.method, c.url.replace('https://waha.example.com', '')])).toEqual([['DELETE', '/api/default/profile/picture']]);
  });
});

describe('leer y cambiar el perfil (proveedor falso)', () => {
  it('arranca con el perfil de ejemplo; cambiar nombre, info y foto queda; sacar la foto la saca', async () => {
    const p = fakeProvider('profile-lib-1');
    await p.connect('http://x');
    liveFake('profile-lib-1');
    expect(await readOwnProfile(p, LINE_PHONE)).toEqual({ name: FAKE_OWN_PROFILE.name, about: FAKE_OWN_PROFILE.about, picture: '', phone: LINE_PHONE });
    const saved = await saveOwnProfile(p, LINE_PHONE, { name: 'Ventas', about: 'De 9 a 18', picture: { data: JPEG_B64, mimetype: 'image/jpeg' } });
    expect(saved).toEqual({ name: 'Ventas', about: 'De 9 a 18', picture: `data:image/jpeg;base64,${JPEG_B64}`, phone: LINE_PHONE });
    expect(await readOwnProfile(p, LINE_PHONE)).toEqual(saved);
    expect((await saveOwnProfile(p, LINE_PHONE, { picture: null })).picture).toBe('');
  });

  it('un servidor que no responde o una línea sin conectar se dicen así', async () => {
    const p = fakeProvider('profile-lib-2');
    await p.connect('http://x');
    liveFake('profile-lib-2');
    await expect(saveOwnProfile(p, LINE_PHONE, { name: 'fail now' })).rejects.toMatchObject({ code: 'send_failed', status: 502 });
    await p.disconnect!();
    await expect(readOwnProfile(p, LINE_PHONE)).rejects.toMatchObject({ code: 'not_connected', status: 409 });
    await expect(readOwnProfile({ ...p, caps: { ...p.caps, profile: false } }, LINE_PHONE)).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('quién puede (rutas)', () => {
  const linesGet = (id: string) => lines.GET(new Request(`http://x/api/groups/profile?number=${encodeURIComponent(id)}`));
  const linesPost = (id: string, body: unknown) =>
    lines.POST(new Request(`http://x/api/groups/profile?number=${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

  it('Lines: quien administra la línea la lee y la cambia; un compañero sin permiso, otro workspace o nadie, no', async () => {
    const w = await workspaceWithMember('waprof');
    const n = await line(w.owner.id);

    session.user = null;
    expect((await linesGet(n.id)).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect([403, 404]).toContain((await linesGet(n.id)).status);
    expect([403, 404]).toContain((await linesPost(n.id, { name: 'Otro' })).status);
    session.user = asMember(w.owner, w.member);
    expect([403, 404]).toContain((await linesGet(n.id)).status);
    expect([403, 404]).toContain((await linesPost(n.id, { name: 'Otro' })).status);

    session.user = asOwner(w.owner);
    const read = await linesGet(n.id);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ name: FAKE_OWN_PROFILE.name, phone: LINE_PHONE });
    const saved = await linesPost(n.id, { name: 'Ventas Norte', about: 'Hola' });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ name: 'Ventas Norte', about: 'Hola' });
    expect(await (await linesGet(n.id)).json()).toMatchObject({ name: 'Ventas Norte', about: 'Hola' });
    const bad = await linesPost(n.id, { name: '' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'name_required' });
  });

  it('Inbox: solo los números propios; uno ajeno no se encuentra', async () => {
    const ana = await makeUser('waprof-ana');
    const beto = await makeUser('waprof-beto');
    const { account } = await connectWhatsapp(ana.id);
    liveFake(`inbox-${account.id}`);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(LINE_PHONE, account.id);
    const url = `http://x/api/inbox/whatsapp/profile?account=${encodeURIComponent(account.id)}`;
    const post = (body: unknown) => inbox.POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

    session.user = null;
    expect((await inbox.GET(new Request(url))).status).toBe(401);
    session.user = asOwner(beto);
    expect((await inbox.GET(new Request(url))).status).toBe(404);
    expect((await post({ name: 'Otro' })).status).toBe(404);

    session.user = asOwner(ana);
    expect(await (await inbox.GET(new Request(url))).json()).toMatchObject({ name: FAKE_OWN_PROFILE.name, phone: LINE_PHONE });
    const saved = await post({ about: 'De vacaciones' });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ about: 'De vacaciones' });
    expect((await post({ about: 'z'.repeat(PROFILE_ABOUT_MAX + 1) })).status).toBe(400);
  });
});
