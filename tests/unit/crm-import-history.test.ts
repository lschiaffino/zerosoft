/**
 * CRM — historial de importaciones CSV: qué guarda cada import (quién,
 * archivo, filas originales con error, registros creados), el archivo de
 * errores, deshacer (solo lo creado, a la papelera, solo lo que la persona ve)
 * y quién ve qué (admin todas, miembro las suyas, otro workspace nada).
 * Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createPipeline, createStage } from '@/lib/crm';
import enCrm from '@/messages/en/crm.json';
import esCrm from '@/messages/es/crm.json';
import { importCompanies, importContacts, importDeals, importErrorRows } from '@/lib/crm-import';
import { errorFileCsv, listImportHistory, undoImport, type ImportHistoryViewer } from '@/lib/crm-import-history';
import { listTrash } from '@/lib/crm-trash';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
// getTranslations no corre en vitest: los textos reales del archivo de errores.
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale }: { locale: string }) => (key: string) =>
    ((locale === 'es' ? esCrm : enCrm).importHistory.file as Record<string, string>)[key],
}));

const importRoute = await import('@/app/api/crm/import/route');
const historyRoute = await import('@/app/api/crm/import/history/route');
const errorsRoute = await import('@/app/api/crm/import/history/errors/route');
const undoRoute = await import('@/app/api/crm/import/history/undo/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const post = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const get = (url: string) => new NextRequest(`http://localhost${url}`);

const LABELS = { row: 'Row', status: 'Status', error: 'Reason', notImported: 'Not imported', importedWithWarnings: 'Imported with warnings' };

function ownerViewer(ws: string): ImportHistoryViewer {
  return { workspaceId: ws, personId: ws, admin: true, scope: null };
}

async function exists(table: string, id: string): Promise<boolean> {
  return !!(await getDb().prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id));
}

describe('importErrorRows / errorFileCsv (puros)', () => {
  it('agrupa los mensajes por fila, con sus celdas y si la fila entró', () => {
    const rows = importErrorRows(
      ['Row 2: invalid email "x"', 'Row 3: source "zz" is not an active option, left out', 'Row 2: other', 'general'],
      new Set([1, 3]),
      [['a@ok.example', 'A'], ['x', 'B'], ['c@ok.example', 'C']],
    );
    expect(rows).toEqual([
      { row: 0, imported: false, cells: [], messages: ['general'] },
      { row: 2, imported: false, cells: ['x', 'B'], messages: ['invalid email "x"', 'other'] },
      { row: 3, imported: true, cells: ['c@ok.example', 'C'], messages: ['source "zz" is not an active option, left out'] },
    ]);
  });

  it('el CSV trae las columnas originales más fila, estado y motivo, sin abrir fórmulas', () => {
    const csv = errorFileCsv(
      ['email', 'name'],
      [{ row: 2, imported: false, cells: ['=cmd', 'Bo, Jr'], messages: ['invalid email "=cmd"'] }],
      LABELS,
    );
    const [head, line] = csv.split('\r\n');
    expect(head).toBe('email,name,Row,Status,Reason');
    expect(line).toBe(`'=cmd,"Bo, Jr",2,Not imported,"invalid email ""=cmd"""`);
  });
});

describe('historial y deshacer', () => {
  it('guarda quién, archivo, filas con error y lo creado; deshacer borra solo lo creado y va a la papelera', async () => {
    const w = await workspaceWithMember('imphist-a');
    const ws = w.owner.id;
    const existing = await createContact(ws, { firstName: 'Keep', email: 'keep@imphist-a.example' });
    const res = await importContacts(
      ws,
      [
        { email: 'keep@imphist-a.example', jobTitle: 'Updated' },
        { email: 'new@imphist-a.example', firstName: 'New', companyName: 'Imphist New Co' },
        { email: 'not-an-email' },
      ],
      'update',
      {
        linkScope: null,
        source: {
          actorId: ws,
          fileName: 'contacts.csv',
          headers: ['Email', 'First', 'Company'],
          rows: [['keep@imphist-a.example', '', ''], ['new@imphist-a.example', 'New', 'Imphist New Co'], ['not-an-email', '', '']],
        },
      },
    );
    expect(res).toMatchObject({ created: 1, updated: 1, skipped: 0 });

    const [item] = await listImportHistory(ownerViewer(ws));
    expect(item).toMatchObject({ entity: 'contacts', fileName: 'contacts.csv', mode: 'update', created: 1, updated: 1, errors: 1, failedRows: 1, remaining: 2, canUndo: true, undoneAt: null });

    const newContact = (await getDb().prepare("SELECT id, company_id FROM crm_contacts WHERE user_id = ? AND email = 'new@imphist-a.example'").get(ws)) as { id: string; company_id: string };
    expect(newContact.company_id).toBeTruthy();

    // Archivo de errores por la ruta: la fila original y el motivo.
    session.user = asOwner(w.owner);
    const file = await errorsRoute.GET(get(`/api/crm/import/history/errors?id=${item.id}&locale=es`));
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toContain('text/csv');
    expect(file.headers.get('content-disposition')).toContain('contacts-errors.csv');
    const text = await file.text();
    expect(text.split('\r\n')[0]).toBe('Email,First,Company,Fila,Estado,Motivo');
    expect(text).toContain('not-an-email,,,3,No importada,"invalid email ""not-an-email"""');

    // Deshacer: el creado y su empresa a la papelera; el actualizado queda.
    const undo = await undoRoute.POST(post('/api/crm/import/history/undo', { id: item.id }));
    expect(undo.status).toBe(200);
    expect(await undo.json()).toEqual({ deleted: 2 });
    expect(await exists('crm_contacts', newContact.id)).toBe(false);
    expect(await exists('crm_companies', newContact.company_id)).toBe(false);
    expect(await exists('crm_contacts', existing.id)).toBe(true);
    const trash = await listTrash(ws);
    expect(trash.map((t) => t.record_id)).toEqual(expect.arrayContaining([newContact.id, newContact.company_id]));

    const after = (await (await historyRoute.GET()).json()) as { rows: Array<{ id: string; remaining: number; canUndo: boolean; undoneCount: number; undoneAt: string | null }> };
    const row = after.rows.find((r) => r.id === item.id)!;
    expect(row).toMatchObject({ remaining: 0, canUndo: false, undoneCount: 2 });
    expect(row.undoneAt).toBeTruthy();
  });

  it('empresas y deals: anota lo creado (también contactos y empresas por asociación)', async () => {
    const w = await workspaceWithMember('imphist-b');
    const ws = w.owner.id;
    const p = await createPipeline(ws, 'Imphist');
    await createStage(ws, p.id, { name: 'Open' });
    await importCompanies(ws, [{ name: 'Imphist B Co', domain: 'imphist-b.example' }, {}], 'skip', { linkScope: null });
    const deals = await importDeals(
      ws,
      [{ name: 'Imphist deal', companyName: 'Imphist B Other', contactEmail: 'buyer@imphist-b2.example' }],
      'skip',
      { linkScope: null },
    );
    expect(deals.errors).toEqual([]);
    expect(deals.created).toBe(1);
    const list = await listImportHistory(ownerViewer(ws));
    const byEntity = Object.fromEntries(list.map((i) => [i.entity, i]));
    expect(byEntity.companies).toMatchObject({ created: 1, remaining: 1, failedRows: 1 });
    // Deal + empresa nueva + contacto nuevo.
    expect(byEntity.deals.remaining).toBe(3);
    const res = await undoImport(ownerViewer(ws), byEntity.deals.id);
    expect(res).toEqual({ ok: true, deleted: 3 });
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM crm_deals WHERE user_id = ? AND name = 'Imphist deal'").get(ws)) as { n: number }).n).toBe(0);
    // La empresa del otro import sigue.
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM crm_companies WHERE user_id = ? AND name = 'Imphist B Co'").get(ws)) as { n: number }).n).toBe(1);
  });

  it('miembro: ve y deshace solo sus importaciones, y solo borra los registros que ve', async () => {
    const w = await workspaceWithMember('imphist-c');
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');

    // El owner importa: el miembro no la ve, ni su archivo, ni la deshace.
    session.user = asOwner(w.owner);
    const ownerRes = await importRoute.POST(
      post('/api/crm/import', { entity: 'contacts', mode: 'skip', rows: [{ email: 'boss@imphist-c.example' }, { email: 'bad' }], source: { fileName: 'boss.csv', headers: ['email'], rows: [['boss@imphist-c.example'], ['bad']] } }),
    );
    expect(ownerRes.status).toBe(200);
    const ownerImport = ((await (await historyRoute.GET()).json()) as { rows: Array<{ id: string; fileName: string }> }).rows[0];
    expect(ownerImport.fileName).toBe('boss.csv');

    session.user = asMember(w.owner, w.member);
    // Una fila queda del miembro; la otra se la asigna al owner (que el miembro no ve).
    const memberRes = await importRoute.POST(
      post('/api/crm/import', {
        entity: 'contacts',
        mode: 'skip',
        rows: [{ email: 'mine@imphist-c.example', ownerEmail: w.member.email }, { email: 'theirs@imphist-c.example', ownerEmail: w.owner.email }],
      }),
    );
    expect(memberRes.status).toBe(200);
    const memberList = ((await (await historyRoute.GET()).json()) as { rows: Array<{ id: string; remaining: number; canUndo: boolean; actorName: string }> }).rows;
    expect(memberList.map((r) => r.id)).not.toContain(ownerImport.id);
    expect(memberList).toHaveLength(1);
    expect(memberList[0]).toMatchObject({ remaining: 1, canUndo: true });

    expect((await errorsRoute.GET(get(`/api/crm/import/history/errors?id=${ownerImport.id}`))).status).toBe(404);
    expect((await undoRoute.POST(post('/api/crm/import/history/undo', { id: ownerImport.id }))).status).toBe(404);
    expect(await exists('crm_contacts', ((await getDb().prepare("SELECT id FROM crm_contacts WHERE email = 'boss@imphist-c.example'").get()) as { id: string }).id)).toBe(true);

    const undo = await undoRoute.POST(post('/api/crm/import/history/undo', { id: memberList[0].id }));
    expect(await undo.json()).toEqual({ deleted: 1 });
    const left = (await getDb().prepare("SELECT email FROM crm_contacts WHERE user_id = ? AND email LIKE '%@imphist-c.example' ORDER BY email").all(ws)) as Array<{ email: string }>;
    expect(left.map((r) => r.email)).toEqual(['boss@imphist-c.example', 'theirs@imphist-c.example']);

    // El owner ve las dos y puede terminar de deshacer la del miembro.
    session.user = asOwner(w.owner);
    const all = ((await (await historyRoute.GET()).json()) as { rows: Array<{ id: string; remaining: number; canUndo: boolean }> }).rows;
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.id === memberList[0].id)).toMatchObject({ remaining: 1, canUndo: true });
  });

  it('anónimo 401; otro workspace no ve ni deshace', async () => {
    const w = await workspaceWithMember('imphist-d');
    await importContacts(w.owner.id, [{ email: 'x@imphist-d.example' }], 'skip', { linkScope: null });
    const [item] = await listImportHistory(ownerViewer(w.owner.id));

    expect((await historyRoute.GET()).status).toBe(401);
    expect((await errorsRoute.GET(get(`/api/crm/import/history/errors?id=${item.id}`))).status).toBe(401);
    expect((await undoRoute.POST(post('/api/crm/import/history/undo', { id: item.id }))).status).toBe(401);

    session.user = asOwner(w.stranger);
    expect(((await (await historyRoute.GET()).json()) as { rows: unknown[] }).rows).toHaveLength(0);
    expect((await errorsRoute.GET(get(`/api/crm/import/history/errors?id=${item.id}`))).status).toBe(404);
    expect((await undoRoute.POST(post('/api/crm/import/history/undo', { id: item.id }))).status).toBe(404);
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM crm_contacts WHERE email = 'x@imphist-d.example'").get()) as { n: number }).n).toBe(1);
  });
});
