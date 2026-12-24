import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { addMember, createTeam, removeMember } from '@/lib/teams';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { groupsViewer } from '@/lib/groups-access';
import { copyLineOrganization, coverFilters, lineOrganization, lineOrganizations, ownerFolderScope } from '@/lib/groups-cover';
import { createFolder, deleteFolder, listFolders, moveChatsToFolder, setLineAccess, updateFolder } from '@/lib/groups-lines';
import { createSavedList, deleteSavedList, listSavedLists, updateSavedList } from '@/lib/groups-org';
import { addMessage, applyThreadAction, createAccount, createFolder as createInboxFolder, upsertThread } from '@/lib/inbox/core';
import { addThreadsToFolder } from '@/lib/inbox/import';
import { copyOwnerOrder, pinSharedForMe, sharedWithMe, shareThread, unshareThread } from '@/lib/inbox/team';
import { byMyOrder, byOwnerOrder, hasOwnerOrder } from '@/components/inbox/shared-order';
import { asMember, asOwner } from './access-helpers';
import { makeUser } from './helpers';

/**
 * Cubrir una línea (lib/groups-cover.ts): quien tiene acceso a la línea de otra persona la ve como ella la organiza
 * (sus listas privadas de esa línea y sus carpetas con chats de esa línea), y nadie más recibe nada. En Inbox, lo
 * mismo para las conversaciones compartidas. Nombres y números inventados.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});

const msg = (chatId: string, id: string, senderName: string) => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe: false,
  senderPhone: chatId.split('@')[0],
  senderName,
  providerMessageId: id,
  body: 'hola',
});

async function line(ws: string, label: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name: label });
  await connectNumber(ws, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return (await getNumberRowById(n.id))!;
}

/**
 * Un workspace con Ana (dueña de las líneas "Ventas" y "Soporte"), Beto (la cubre en Ventas), Dora (member sin
 * acceso a ninguna de las dos), Carla (admin) y un invitado. Ventas tiene dos chats y Soporte uno.
 */
async function world(label: string) {
  const owner = await makeUser(`${label}-ws`);
  const ana = await makeUser(`${label}-ana`);
  const beto = await makeUser(`${label}-beto`);
  const dora = await makeUser(`${label}-dora`);
  const carla = await makeUser(`${label}-carla`);
  const guest = await makeUser(`${label}-guest`);
  const team = await createTeam(owner.id, 'Workspace');
  for (const u of [ana, beto, dora]) await addMember(team.id, u.id, 'member');
  await addMember(team.id, carla.id, 'admin');
  await addMember(team.id, guest.id, 'guest');
  const ventas = await line(owner.id, 'Ventas');
  const soporte = await line(owner.id, 'Soporte');
  await ingestEvents(ventas, [msg('5491100000401@c.us', `${label}-V1`, 'Cliente Uno'), msg('5491100000402@c.us', `${label}-V2`, 'Cliente Dos')]);
  await ingestEvents(soporte, [msg('5491100000403@c.us', `${label}-S1`, 'Cliente Tres')]);
  await setLineAccess(owner.id, ventas.id, { ownerId: ana.id, visibility: 'restricted', personIds: [beto.id], teamIds: [] });
  await setLineAccess(owner.id, soporte.id, { ownerId: ana.id, visibility: 'restricted', personIds: [], teamIds: [] });
  const chats = (await listChats(owner.id, owner.id)).rows;
  const by = (name: string) => chats.find((c) => c.name === name)!;
  const v = (id: string, role: 'member' | 'admin' | 'owner' | 'guest') => groupsViewer(owner.id, id, role);
  return {
    ws: owner.id,
    owner,
    ana,
    beto,
    dora,
    carla,
    guest,
    team,
    ventas,
    soporte,
    uno: by('Cliente Uno'),
    dos: by('Cliente Dos'),
    tres: by('Cliente Tres'),
    vAna: await v(ana.id, 'member'),
    vBeto: await v(beto.id, 'member'),
    vDora: await v(dora.id, 'member'),
    vCarla: await v(carla.id, 'admin'),
    vOwner: await v(owner.id, 'owner'),
    vGuest: await v(guest.id, 'guest'),
  };
}

/** Lo que Ana tiene armado: listas privadas (general, de Ventas, de Soporte), una compartida, y carpetas con chats de las dos líneas. */
async function organize(w: Awaited<ReturnType<typeof world>>) {
  const general = await createSavedList(w.ws, w.ana.id, { name: 'Activos', filters: { assignees: ['me'], unread: 'yes' } });
  const deVentas = await createSavedList(w.ws, w.ana.id, { name: 'Ventas hoy', filters: { lines: [w.ventas.id], waiting: 'yes' } });
  const deSoporte = await createSavedList(w.ws, w.ana.id, { name: 'Soporte urgente', filters: { lines: [w.soporte.id] } });
  const deLasDos = await createSavedList(w.ws, w.ana.id, { name: 'Las dos', filters: { lines: [w.ventas.id, w.soporte.id] } });
  const compartida = await createSavedList(w.ws, w.ana.id, { name: 'Del equipo', shared: true, filters: { flagged: 'yes' } });
  const fVentas = await createFolder(w.ws, w.ana.id, { name: 'Al día' });
  const fSoporte = await createFolder(w.ws, w.ana.id, { name: 'Reclamos' });
  const fMixta = await createFolder(w.ws, w.ana.id, { name: 'Mixta' });
  const fVacia = await createFolder(w.ws, w.ana.id, { name: 'Vacía' });
  await moveChatsToFolder(w.ws, w.vAna, [w.uno.id], fVentas.id);
  await moveChatsToFolder(w.ws, w.vAna, [w.tres.id], fSoporte.id);
  return { general, deVentas, deSoporte, deLasDos, compartida, fVentas, fSoporte, fMixta, fVacia };
}

describe('coverFilters', () => {
  it('saca la línea, pasa "míos" a la dueña y descarta las listas de otra línea', () => {
    expect(coverFilters({ assignees: ['me', 'none'], unread: 'yes' }, 'L1', 'ana')).toEqual({ assignees: ['ana', 'none'], unread: 'yes' });
    expect(coverFilters({ lines: ['L1'], waiting: 'yes' }, 'L1', 'ana')).toEqual({ waiting: 'yes' });
    expect(coverFilters({ lines: ['L2'] }, 'L1', 'ana')).toBeNull();
    expect(coverFilters({ lines: ['L1', 'L2'] }, 'L1', 'ana')).toBeNull();
    // El formato de antes (numberId) también cuenta como "de esa línea".
    expect(coverFilters({ numberId: 'L2', filter: 'mine' }, 'L1', 'ana')).toBeNull();
    expect(coverFilters('roto', 'L1', 'ana')).toEqual({});
  });
});

describe('Lines: ver la línea como la organiza su dueña', () => {
  it('quien cubre la línea ve las listas privadas de esa línea y las carpetas con chats de esa línea, y nada de otras líneas', async () => {
    const w = await world('cv-ok');
    const o = await organize(w);
    const org = (await lineOrganization(w.vBeto, w.ventas.id))!;
    expect(org.owner).toEqual({ id: w.ana.id, name: expect.any(String) });
    // La general y la de Ventas; ni la de Soporte, ni la que nombra las dos, ni la compartida (esa ya la ve como cualquiera).
    expect(org.lists.map((l) => l.name)).toEqual(['Activos', 'Ventas hoy']);
    expect(org.lists[0].filters).toEqual({ assignees: [w.ana.id], unread: 'yes' });
    expect(org.lists[1].filters).toEqual({ waiting: 'yes' });
    // Solo la carpeta con un chat de Ventas: ni la de Soporte, ni la vacía.
    expect(org.folders).toEqual([{ id: o.fVentas.id, name: 'Al día', chats: 1 }]);
    const text = JSON.stringify(await lineOrganizations(w.vBeto));
    for (const secret of ['Soporte urgente', 'Las dos', 'Reclamos', 'Mixta', 'Vacía', w.soporte.id]) expect(text).not.toContain(secret);

    // Una carpeta con chats de las dos líneas: se ve su nombre, pero solo cuenta y trae el chat de Ventas.
    await moveChatsToFolder(w.ws, w.vAna, [w.dos.id, w.tres.id], o.fMixta.id);
    const again = (await lineOrganization(w.vBeto, w.ventas.id))!;
    expect(again.folders).toEqual([
      { id: o.fVentas.id, name: 'Al día', chats: 1 },
      { id: o.fMixta.id, name: 'Mixta', chats: 1 },
    ]);
    const scope = (await ownerFolderScope(w.vBeto, w.ventas.id, o.fMixta.id))!;
    expect(scope).toEqual({ numberId: w.ventas.id, ownerId: w.ana.id, folderId: o.fMixta.id });
    const rows = (await listChats(w.ws, w.beto.id, { viewer: w.vBeto, ownerFolder: scope })).rows;
    expect(rows.map((c) => c.id)).toEqual([w.dos.id]);
    // Los chats siguen sin carpeta para quien cubre: lo de Ana no pasa a ser suyo.
    expect(rows[0].folderId).toBeNull();
    expect((await listFolders(w.ws, w.beto.id, w.vBeto)).folders).toEqual([]);
    expect((await listSavedLists(w.ws, w.beto.id)).map((l) => l.name)).toEqual(['Del equipo']);
  });

  it('sin acceso a la línea no se recibe nada: member sin acceso, invitado, otro workspace', async () => {
    const w = await world('cv-no');
    const o = await organize(w);
    const stranger = await makeUser('cv-no-stranger');
    const vStranger = await groupsViewer(stranger.id, stranger.id, 'owner');
    const vFake = await groupsViewer(stranger.id, w.beto.id, 'owner');
    for (const viewer of [w.vDora, w.vGuest, vStranger, vFake]) {
      expect(await lineOrganization(viewer, w.ventas.id)).toBeNull();
      expect(await lineOrganization(viewer, w.soporte.id)).toBeNull();
      expect(await lineOrganizations(viewer)).toEqual([]);
      expect(await ownerFolderScope(viewer, w.ventas.id, o.fVentas.id)).toBeNull();
    }
    // Quien cubre Ventas no cubre Soporte: de esa línea no recibe nada, ni pidiendo una carpeta de Ana por su id.
    expect(await lineOrganization(w.vBeto, w.soporte.id)).toBeNull();
    expect(await ownerFolderScope(w.vBeto, w.soporte.id, o.fSoporte.id)).toBeNull();
    // La carpeta de Soporte pedida "como si fuera de Ventas" no trae el chat de Soporte.
    const cross = await ownerFolderScope(w.vBeto, w.ventas.id, o.fSoporte.id);
    expect(cross).not.toBeNull();
    expect((await listChats(w.ws, w.beto.id, { viewer: w.vBeto, ownerFolder: cross! })).rows).toEqual([]);
    // Una carpeta de otra persona (no la dueña de la línea) o del equipo no vale.
    const deBeto = await createFolder(w.ws, w.beto.id, { name: 'De Beto' });
    const deEquipo = await createFolder(w.ws, w.carla.id, { name: 'Equipo', team: true }, { admin: true });
    expect(await ownerFolderScope(w.vCarla, w.ventas.id, deBeto.id)).toBeNull();
    expect(await ownerFolderScope(w.vBeto, w.ventas.id, deEquipo.id)).toBeNull();
    expect(await ownerFolderScope(w.vBeto, w.ventas.id, 'no-existe')).toBeNull();
    expect(await ownerFolderScope(w.vBeto, '', o.fVentas.id)).toBeNull();
  });

  it('la dueña no se cubre a sí misma, una línea sin dueña no tiene organización, y los admins ven las líneas que ven', async () => {
    const w = await world('cv-own');
    await organize(w);
    expect(await lineOrganization(w.vAna, w.ventas.id)).toBeNull();
    expect(await lineOrganizations(w.vAna)).toEqual([]);
    // Admin y dueño del workspace ven todas las líneas: pueden cubrir las dos.
    for (const viewer of [w.vCarla, w.vOwner]) {
      expect((await lineOrganizations(viewer)).map((x) => x.numberId).sort()).toEqual([w.ventas.id, w.soporte.id].sort());
      expect((await lineOrganization(viewer, w.soporte.id))!.lists.map((l) => l.name)).toEqual(['Activos', 'Soporte urgente']);
    }
    await setLineAccess(w.ws, w.ventas.id, { ownerId: null });
    expect(await lineOrganization(w.vBeto, w.ventas.id)).toBeNull();
    expect(await lineOrganization(w.vCarla, w.ventas.id)).toBeNull();
  });

  it('sacarle el acceso, o que la dueña deje el workspace, lo corta en el próximo pedido', async () => {
    const w = await world('cv-cut');
    const o = await organize(w);
    expect(await lineOrganization(w.vBeto, w.ventas.id)).not.toBeNull();
    await setLineAccess(w.ws, w.ventas.id, { personIds: [] });
    expect(await lineOrganization(w.vBeto, w.ventas.id)).toBeNull();
    expect(await ownerFolderScope(w.vBeto, w.ventas.id, o.fVentas.id)).toBeNull();
    // Por equipo de Lines también vale; y con Ana fuera del workspace, ya no.
    await setLineAccess(w.ws, w.ventas.id, { personIds: [w.beto.id] });
    expect(await lineOrganization(w.vBeto, w.ventas.id)).not.toBeNull();
    await removeMember(w.team.id, w.ana.id);
    expect(await lineOrganization(w.vBeto, w.ventas.id)).toBeNull();
    expect(await lineOrganization(w.vCarla, w.ventas.id)).toBeNull();
  });

  it('con acceso por etiqueta, las carpetas cuentan solo los chats que quien cubre puede ver', async () => {
    const w = await world('cv-label');
    const o = await organize(w);
    await moveChatsToFolder(w.ws, w.vAna, [w.dos.id], o.fVentas.id);
    const restricted = { ...w.vBeto, restricted: true };
    // Sin etiquetas ni chats asignados no ve ningún chat: tampoco el nombre de la carpeta.
    expect((await lineOrganization(restricted, w.ventas.id))!.folders).toEqual([]);
    await getDb().prepare('UPDATE groups_chats SET assigned_to = ? WHERE id = ?').run(w.beto.id, w.uno.id);
    expect((await lineOrganization(restricted, w.ventas.id))!.folders).toEqual([{ id: o.fVentas.id, name: 'Al día', chats: 1 }]);
    const scope = (await ownerFolderScope(restricted, w.ventas.id, o.fVentas.id))!;
    expect((await listChats(w.ws, w.beto.id, { viewer: restricted, ownerFolder: scope })).rows.map((c) => c.id)).toEqual([w.uno.id]);
  });

  it('no escribe: leer la organización no cambia ninguna fila', async () => {
    const w = await world('cv-ro');
    const o = await organize(w);
    const snapshot = async () =>
      JSON.stringify([
        await getDb().prepare('SELECT * FROM groups_saved_lists WHERE user_id = ? ORDER BY id').all(w.ws),
        await getDb().prepare('SELECT * FROM groups_folders WHERE user_id = ? ORDER BY id').all(w.ws),
        await getDb().prepare('SELECT * FROM groups_chat_folders WHERE user_id = ? ORDER BY chat_id').all(w.ws),
        await getDb().prepare('SELECT * FROM groups_user_prefs WHERE user_id = ? ORDER BY person_id, key').all(w.ws),
      ]);
    const before = await snapshot();
    await lineOrganizations(w.vBeto);
    await lineOrganization(w.vBeto, w.ventas.id);
    const scope = (await ownerFolderScope(w.vBeto, w.ventas.id, o.fVentas.id))!;
    await listChats(w.ws, w.beto.id, { viewer: w.vBeto, ownerFolder: scope });
    expect(await snapshot()).toBe(before);
  });
});

describe('Lines: mi copia de la organización de la dueña', () => {
  /** Todo lo que es de Ana en Lines: sus listas, sus carpetas y dónde puso cada chat. */
  const ownerSetup = async (w: Awaited<ReturnType<typeof world>>) =>
    JSON.stringify([
      await getDb().prepare('SELECT * FROM groups_saved_lists WHERE user_id = ? AND owner_id = ? ORDER BY id').all(w.ws, w.ana.id),
      await getDb().prepare('SELECT * FROM groups_folders WHERE user_id = ? AND owner_id = ? ORDER BY id').all(w.ws, w.ana.id),
      await getDb().prepare('SELECT * FROM groups_chat_folders WHERE user_id = ? AND person_id = ? ORDER BY chat_id').all(w.ws, w.ana.id),
      await getDb().prepare('SELECT * FROM groups_user_prefs WHERE user_id = ? AND person_id = ? ORDER BY key').all(w.ws, w.ana.id),
    ]);

  it('la copia es de quien cubre: la cambia y la borra entera y lo de la dueña queda idéntico', async () => {
    const w = await world('cv-copy');
    const o = await organize(w);
    await moveChatsToFolder(w.ws, w.vAna, [w.dos.id, w.tres.id], o.fMixta.id);
    const before = await ownerSetup(w);

    const res = (await copyLineOrganization(w.vBeto, w.ventas.id))!;
    expect(res).toEqual({ owner: { id: w.ana.id, name: expect.any(String) }, lists: 2, folders: 2, chats: 2 });
    expect(await ownerSetup(w)).toBe(before);
    // Lo que quedó es de Beto: listas privadas fijas en Ventas y carpetas suyas con los chats de Ventas (no el de Soporte).
    const mine = await listSavedLists(w.ws, w.beto.id);
    const own = mine.filter((l) => l.ownerId === w.beto.id);
    expect(own.map((l) => [l.name, l.shared, l.filters])).toEqual([
      ['Activos', false, { lines: [w.ventas.id], assignees: [w.ana.id], unread: 'yes' }],
      ['Ventas hoy', false, { lines: [w.ventas.id], waiting: 'yes' }],
    ]);
    const folders = (await listFolders(w.ws, w.beto.id, w.vBeto)).folders;
    expect(folders.map((f) => [f.name, f.chats])).toEqual([
      ['Al día', 1],
      ['Mixta', 1],
    ]);
    const betoRows = (await getDb().prepare('SELECT chat_id FROM groups_chat_folders WHERE person_id = ? ORDER BY chat_id').all(w.beto.id)) as Array<{ chat_id: string }>;
    expect(betoRows.map((r) => r.chat_id).sort()).toEqual([w.uno.id, w.dos.id].sort());

    // Repetir la copia no duplica nada.
    expect(await copyLineOrganization(w.vBeto, w.ventas.id)).toMatchObject({ lists: 0, folders: 0, chats: 0 });
    expect((await listSavedLists(w.ws, w.beto.id)).filter((l) => l.ownerId === w.beto.id)).toHaveLength(2);

    // Beto hace de todo con su copia: editar, renombrar, mover, sacar, borrar.
    await updateSavedList(w.ws, w.beto.id, own[0].id, { name: 'Mis activos', filters: { lines: [w.ventas.id], flagged: 'yes' } });
    await deleteSavedList(w.ws, w.beto.id, own[1].id);
    await updateFolder(w.ws, w.beto.id, folders[0].id, { name: 'Lo mío' });
    await moveChatsToFolder(w.ws, w.vBeto, [w.uno.id], folders[1].id);
    await moveChatsToFolder(w.ws, w.vBeto, [w.dos.id], null);
    expect(await deleteFolder(w.ws, w.beto.id, folders[0].id)).toBe(true);
    expect(await deleteFolder(w.ws, w.beto.id, folders[1].id)).toBe(true);
    // Y prueba con lo de Ana por su id: no puede.
    await expect(updateSavedList(w.ws, w.beto.id, o.general.id, { name: 'Robada' })).rejects.toMatchObject({ status: 404 });
    await expect(deleteSavedList(w.ws, w.beto.id, o.deVentas.id)).rejects.toMatchObject({ status: 404 });
    await expect(updateFolder(w.ws, w.beto.id, o.fVentas.id, { name: 'Robada' })).rejects.toMatchObject({ status: 404 });
    await expect(moveChatsToFolder(w.ws, w.vBeto, [w.dos.id], o.fVentas.id)).rejects.toMatchObject({ status: 404 });
    expect(await deleteFolder(w.ws, w.beto.id, o.fVentas.id)).toBe(false);

    // Lo de Ana, fila por fila, igual que antes de todo esto; y ella sigue viendo lo suyo.
    expect(await ownerSetup(w)).toBe(before);
    expect((await listSavedLists(w.ws, w.ana.id)).map((l) => l.name)).toEqual(['Activos', 'Ventas hoy', 'Soporte urgente', 'Las dos', 'Del equipo']);
    expect((await listFolders(w.ws, w.ana.id, w.vAna)).folders.map((f) => f.name)).toEqual(['Al día', 'Reclamos', 'Mixta', 'Vacía']);
    // "Ver como la organiza" sigue mostrando lo de Ana al día, no la copia.
    expect((await lineOrganization(w.vBeto, w.ventas.id))!.lists.map((l) => l.name)).toEqual(['Activos', 'Ventas hoy']);
  });

  it('un chat que quien cubre ya tenía en una carpeta suya se queda donde estaba, y una carpeta suya con el mismo nombre se usa', async () => {
    const w = await world('cv-copy2');
    const o = await organize(w);
    await moveChatsToFolder(w.ws, w.vAna, [w.dos.id], o.fVentas.id);
    const propia = await createFolder(w.ws, w.beto.id, { name: 'Míos' });
    const mismoNombre = await createFolder(w.ws, w.beto.id, { name: 'al día' });
    await moveChatsToFolder(w.ws, w.vBeto, [w.uno.id], propia.id);
    expect(await copyLineOrganization(w.vBeto, w.ventas.id)).toMatchObject({ folders: 1, chats: 1 });
    const rows = (await getDb().prepare('SELECT chat_id, folder_id FROM groups_chat_folders WHERE person_id = ?').all(w.beto.id)) as Array<{ chat_id: string; folder_id: string }>;
    expect(Object.fromEntries(rows.map((r) => [r.chat_id, r.folder_id]))).toEqual({ [w.uno.id]: propia.id, [w.dos.id]: mismoNombre.id });
  });

  it('sin acceso a la línea no hay copia', async () => {
    const w = await world('cv-copy3');
    await organize(w);
    const before = await ownerSetup(w);
    for (const viewer of [w.vDora, w.vGuest, w.vAna]) expect(await copyLineOrganization(viewer, w.ventas.id)).toBeNull();
    expect(await copyLineOrganization(w.vBeto, w.soporte.id)).toBeNull();
    expect(await listSavedLists(w.ws, w.dora.id)).toEqual([expect.objectContaining({ name: 'Del equipo' })]);
    const { POST } = await import('@/app/api/groups/cover/route');
    const post = async (user: SessionUser | null, number: string) => {
      session.user = user;
      return (await POST(new Request('http://x/api/groups/cover', { method: 'POST', body: JSON.stringify({ number }) }))).status;
    };
    expect(await post(null, w.ventas.id)).toBe(401);
    expect(await post(asMember(w.owner, w.dora), w.ventas.id)).toBe(404);
    expect(await post(asMember(w.owner, w.beto), w.soporte.id)).toBe(404);
    expect(await post(asMember(w.owner, w.beto), w.ventas.id)).toBe(201);
    expect(await ownerSetup(w)).toBe(before);
  });
});

describe('rutas: /api/groups/cover y ?ofolder=', () => {
  it('cada persona recibe solo lo que puede cubrir', async () => {
    const w = await world('cv-rt');
    const o = await organize(w);
    const { GET } = await import('@/app/api/groups/cover/route');
    const { GET: chats } = await import('@/app/api/groups/chats/route');
    const cover = async (user: SessionUser | null, number = '') => {
      session.user = user;
      const res = await GET(new Request(`http://x/api/groups/cover${number ? `?number=${number}` : ''}`));
      return { status: res.status, body: (await res.json()) as { lines?: Array<{ numberId: string }> } };
    };
    const folder = async (user: SessionUser | null, number: string, id: string) => {
      session.user = user;
      const res = await chats(new Request(`http://x/api/groups/chats?number=${number}&ofolder=${id}&meta=0`));
      return { status: res.status, body: (await res.json()) as { rows?: Array<{ id: string }> } };
    };
    const beto = asMember(w.owner, w.beto);
    const dora = asMember(w.owner, w.dora);
    const stranger = asOwner(await makeUser('cv-rt-stranger'));

    expect((await cover(null)).status).toBe(401);
    expect((await cover(beto)).body.lines!.map((x) => x.numberId)).toEqual([w.ventas.id]);
    expect((await cover(beto, w.soporte.id)).body.lines).toEqual([]);
    expect((await cover(dora)).body.lines).toEqual([]);
    expect((await cover(dora, w.ventas.id)).body.lines).toEqual([]);
    expect((await cover(stranger, w.ventas.id)).body.lines).toEqual([]);
    expect((await cover(asMember(w.owner, w.ana), w.ventas.id)).body.lines).toEqual([]);

    expect((await folder(beto, w.ventas.id, o.fVentas.id)).body.rows!.map((r) => r.id)).toEqual([w.uno.id]);
    expect((await folder(null, w.ventas.id, o.fVentas.id)).status).toBe(401);
    for (const [user, number, id] of [
      [dora, w.ventas.id, o.fVentas.id],
      [stranger, w.ventas.id, o.fVentas.id],
      [beto, w.soporte.id, o.fSoporte.id],
      [beto, '', o.fVentas.id],
    ] as const) {
      const r = await folder(user, number, id);
      expect(r.status).toBe(404);
      expect(r.body.rows).toBeUndefined();
    }
    // El kanban lee los mismos parámetros: misma regla.
    const { GET: kanban } = await import('@/app/api/groups/kanban/route');
    const board = async (user: SessionUser | null, number: string, id: string) => {
      session.user = user;
      return (await kanban(new Request(`http://x/api/groups/kanban?board=team&number=${number}&ofolder=${id}`))).status;
    };
    expect(await board(beto, w.ventas.id, o.fVentas.id)).toBe(200);
    expect(await board(dora, w.ventas.id, o.fVentas.id)).toBe(404);
    expect(await board(beto, w.soporte.id, o.fSoporte.id)).toBe(404);
    // La carpeta personal de otra persona sigue sin abrirse con ?folder=.
    expect((await (async () => {
      session.user = beto;
      return (await chats(new Request(`http://x/api/groups/chats?folder=${o.fVentas.id}&meta=0`))).json();
    })()) as { rows: unknown[] }).toMatchObject({ rows: [] });
  });
});

describe('Inbox: compartidos conmigo, como lo tiene quien compartió', () => {
  it('solo de los hilos compartidos sale si la dueña los tiene fijados y en qué carpeta', async () => {
    const owner = await makeUser('cv-ib-ws');
    const ana = await makeUser('cv-ib-ana');
    const beto = await makeUser('cv-ib-beto');
    const dora = await makeUser('cv-ib-dora');
    const team = await createTeam(owner.id, 'Workspace');
    for (const u of [ana, beto, dora]) await addMember(team.id, u.id, 'member');
    const acc = await createAccount(ana.id, { kind: 'whatsapp', provider: 'fake', label: 'Personal' });
    const mk = async (ext: string, title: string) => {
      const t = await upsertThread(acc, { externalId: `${ext}@c.us`, kind: 'dm', title, handle: ext });
      await addMessage(t, { externalId: `m-${ext}`, fromMe: false, senderName: title, body: 'hola', sentAt: new Date().toISOString() });
      return t;
    };
    const uno = await mk('5491100000501', 'Hilo Uno');
    const dos = await mk('5491100000502', 'Hilo Dos');
    const privado = await mk('5491100000503', 'Hilo Privado');
    const carpeta = await createInboxFolder(ana.id, { name: 'Clientes al día' });
    const otra = await createInboxFolder(ana.id, { name: 'Cosas mías' });
    await addThreadsToFolder(ana.id, carpeta.id, [dos.id]);
    await addThreadsToFolder(ana.id, otra.id, [privado.id]);
    await applyThreadAction(ana.id, [dos.id], { action: 'pin' });
    await applyThreadAction(ana.id, [privado.id], { action: 'pin' });
    await shareThread(ana.id, owner.id, uno.id, [beto.id]);
    await shareThread(ana.id, owner.id, dos.id, [beto.id]);

    const mine = await sharedWithMe(beto.id);
    expect(mine.map((x) => [x.title, x.ownerPinned, x.ownerFolders]).sort()).toEqual([
      ['Hilo Dos', true, ['Clientes al día']],
      ['Hilo Uno', false, []],
    ]);
    expect(JSON.stringify(mine)).not.toContain('Cosas mías');
    expect(JSON.stringify(mine)).not.toContain('Hilo Privado');
    expect(hasOwnerOrder(mine)).toBe(true);
    expect(byOwnerOrder(mine).map((x) => x.title)).toEqual(['Hilo Dos', 'Hilo Uno']);
    // Mi orden: Beto copia el de Ana y lo cambia; los fijados y las carpetas de Ana quedan como estaban.
    const anaSetup = async () =>
      JSON.stringify([
        await getDb().prepare('SELECT id, pinned_at, favorite_at, archived_at, done_at FROM inbox_threads WHERE owner_id = ? ORDER BY id').all(ana.id),
        await getDb().prepare('SELECT tf.* FROM inbox_thread_folders tf JOIN inbox_folders f ON f.id = tf.folder_id WHERE f.owner_id = ? ORDER BY tf.thread_id').all(ana.id),
        await getDb().prepare('SELECT * FROM inbox_folders WHERE owner_id = ? ORDER BY id').all(ana.id),
      ]);
    const before = await anaSetup();
    expect(mine.every((x) => !x.myPinned)).toBe(true);
    expect(await copyOwnerOrder(beto.id)).toBe(1);
    expect(byMyOrder(await sharedWithMe(beto.id)).map((x) => [x.title, x.myPinned])).toEqual([
      ['Hilo Dos', true],
      ['Hilo Uno', false],
    ]);
    await pinSharedForMe(beto.id, dos.id, false);
    await pinSharedForMe(beto.id, uno.id, true);
    expect(byMyOrder(await sharedWithMe(beto.id)).map((x) => [x.title, x.myPinned, x.ownerPinned])).toEqual([
      ['Hilo Uno', true, false],
      ['Hilo Dos', false, true],
    ]);
    expect(await anaSetup()).toBe(before);
    // Solo quien lo tiene compartido: ni otra persona, ni un hilo que no le compartieron, ni la dueña por esta vía.
    await expect(pinSharedForMe(dora.id, dos.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(pinSharedForMe(beto.id, privado.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(pinSharedForMe(ana.id, dos.id, false)).rejects.toMatchObject({ status: 404 });
    expect(await copyOwnerOrder(dora.id)).toBe(0);
    expect(await anaSetup()).toBe(before);
    // A quien no le compartieron nada no le llega nada; y al dejar de compartir, se corta.
    expect(await sharedWithMe(dora.id)).toEqual([]);
    await unshareThread(ana.id, dos.id, beto.id);
    expect((await sharedWithMe(beto.id)).map((x) => x.title)).toEqual(['Hilo Uno']);
    expect(hasOwnerOrder(await sharedWithMe(beto.id))).toBe(false);
  });
});
