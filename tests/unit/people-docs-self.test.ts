import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { listEmployees, peopleContext, updateEmployee, type PeopleCtx } from '@/lib/people';
import { canDeleteDocument, deleteDocument, getDocumentFile, listDocuments, uploadDocument, SELF_UPLOADS_PER_DAY } from '@/lib/people-docs';
import type { PeopleViewer } from '@/lib/people-access';

const uid = () => Math.random().toString(36).slice(2, 10);
const pdf = () => ({ name: 'certificate.pdf', buffer: Buffer.from('%PDF-1.4\n% test file\n', 'utf8') });
const viewer = (v: Partial<PeopleViewer>): PeopleViewer => ({ personId: 'u_me', employeeId: 'e_me', hr: false, reports: new Set(), ...v });

describe('borrar un documento: quién puede', () => {
  it('HR siempre; la persona solo lo que subió a su ficha', () => {
    expect(canDeleteDocument(viewer({ hr: true }), { employeeId: 'e_x', byEmployee: false })).toBe(true);
    expect(canDeleteDocument(viewer({}), { employeeId: 'e_me', byEmployee: true })).toBe(true);
    expect(canDeleteDocument(viewer({}), { employeeId: 'e_me', byEmployee: false })).toBe(false);
    expect(canDeleteDocument(viewer({}), { employeeId: 'e_x', byEmployee: true })).toBe(false);
    expect(canDeleteDocument(viewer({}), { employeeId: null, byEmployee: false })).toBe(false);
  });
});

describe('documentos que sube la persona a su ficha', () => {
  let owner: string;
  let hr: PeopleCtx;
  let users: Record<string, string>;
  let ids: Record<string, string>;
  const as = (u: string) => peopleContext(owner, u, 'member');

  beforeAll(async () => {
    const o = await upsertUser({ email: `selfdoc-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    users = {};
    for (const name of ['carla', 'dani', 'manager']) {
      const u = await upsertUser({ email: `selfdoc-${name}-${uid()}@example.com`, name: name[0].toUpperCase() + name.slice(1), image: null });
      await addMember(team.id, u.id, 'member');
      users[name] = u.id;
    }
    hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    const byUser = (u: string) => all.find((e) => e.userId === u)!.id;
    ids = { carla: byUser(users.carla), dani: byUser(users.dani), manager: byUser(users.manager) };
    await updateEmployee(hr, ids.carla, { managerId: ids.manager });
  });

  it('sube a su ficha: lo ven ella y HR, sin acuse ni política, y HR recibe el aviso', async () => {
    const carla = await as(users.carla);
    const doc = await uploadDocument(carla, ids.carla, pdf(), { title: 'Medical certificate', kind: 'policy', visibility: 'hr', requiresAck: true });
    expect(doc).toMatchObject({ title: 'Medical certificate', kind: 'other', visibility: 'employee', requiresAck: false, byEmployee: true, canDelete: true });
    expect((await listDocuments(carla, ids.carla)).map((d) => d.id)).toContain(doc.id);
    expect(await getDocumentFile(carla, doc.id)).not.toBeNull();
    const forHr = (await listDocuments(hr, ids.carla)).find((d) => d.id === doc.id);
    expect(forHr).toMatchObject({ byEmployee: true, canDelete: true });
    const note = await getDb().prepare("SELECT title, href FROM notifications WHERE user_id = ? AND source_id = ?").get(owner, doc.id) as { href: string } | undefined;
    expect(note?.href).toBe(`/app/people/${ids.carla}?tab=documents`);
    // Su manager no lo ve: es de ella y de HR.
    const mgr = await as(users.manager);
    expect((await listDocuments(mgr, ids.carla)).some((d) => d.id === doc.id)).toBe(false);
  });

  it('no sube a la ficha de otra persona ni políticas generales', async () => {
    const dani = await as(users.dani);
    await expect(uploadDocument(dani, ids.carla, pdf(), { title: 'x' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(uploadDocument(dani, null, pdf(), { title: 'x' })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('borra lo suyo, no lo que subió HR; un par no ve ni borra', async () => {
    const carla = await as(users.carla);
    const mine = await uploadDocument(carla, ids.carla, pdf(), { title: 'Tax form', kind: 'tax' });
    const byHr = await uploadDocument(hr, ids.carla, pdf(), { title: 'Contract', kind: 'contract', visibility: 'employee' });
    const seen = await listDocuments(carla, ids.carla);
    expect(seen.find((d) => d.id === byHr.id)).toMatchObject({ byEmployee: false, canDelete: false });
    await expect(deleteDocument(carla, byHr.id)).rejects.toMatchObject({ code: 'forbidden' });
    const dani = await as(users.dani);
    await expect(deleteDocument(dani, mine.id)).rejects.toMatchObject({ code: 'not_found' });
    expect(await deleteDocument(carla, mine.id)).toBe(true);
    expect((await listDocuments(carla, ids.carla)).some((d) => d.id === mine.id)).toBe(false);
    // HR sigue pudiendo borrar lo que subió la persona.
    const again = await uploadDocument(carla, ids.carla, pdf(), { title: 'Diploma' });
    expect(await deleteDocument(hr, again.id)).toBe(true);
  });

  it('otro workspace no sube a esta ficha', async () => {
    const other = await upsertUser({ email: `selfdoc-stranger-${uid()}@example.com`, name: 'Sam', image: null });
    await ensureWorkspace(other.id);
    const stranger = await peopleContext(other.id, other.id, 'owner');
    await expect(uploadDocument(stranger, ids.carla, pdf(), { title: 'x' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it(`tope de ${SELF_UPLOADS_PER_DAY} subidas propias por día`, async () => {
    const dani = await as(users.dani);
    for (let i = 0; i < SELF_UPLOADS_PER_DAY; i++) await uploadDocument(dani, ids.dani, pdf(), { title: `Doc ${i}` });
    await expect(uploadDocument(dani, ids.dani, pdf(), { title: 'One more' })).rejects.toMatchObject({ code: 'upload_limit' });
  });
});
