/**
 * Workflows por criterios que miran un registro asociado, como en HubSpot:
 * cuando cambia la empresa o el contacto de un registro, sus criterios se
 * vuelven a revisar (y con reinscripción, vuelve a entrar).
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createDeal, createPipeline, createStage, updateCompany, updateContact } from '@/lib/crm';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import { associationChanged, relatedCriteriaChanged, MAX_RELATED_RECHECK } from '@/lib/crm-workflow-rules';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const criteria = (entity: 'contact' | 'company' | 'deal') => [{ type: 'criteria_met' as const, config: { entity } }];
const note = [{ type: 'create_activity' as const, config: { type: 'note', subject: 'n' } }];
const bigCompany = { entity: 'company' as const, field: 'domain', op: 'contains' as const, value: 'big' };
const ids = async (ws: string, wf: string) => (await listWorkflowRuns(ws, wf, 500)).map((r) => r.trigger_entity_id);

async function dealIn(ws: string, data: { companyId?: string; contactIds?: string[] }) {
  const p = await createPipeline(ws, 'Sales');
  const s = (await createStage(ws, p.id, { name: 'New' })) as { id: string };
  const res = await createDeal(ws, { name: 'D', pipelineId: p.id, stageId: s.id, ...data });
  if (!res.ok) throw new Error('deal');
  return res.deal;
}

describe('revisar criterios cuando cambia un registro asociado (puro)', () => {
  it('solo otra entidad que mira a la que cambió, y una propiedad de sus criterios', () => {
    expect(relatedCriteriaChanged([bigCompany], 'contact', 'company', ['domain'])).toBe(true);
    expect(relatedCriteriaChanged([bigCompany], 'contact', 'company', ['name'])).toBe(false);
    expect(relatedCriteriaChanged([bigCompany], 'deal', 'company', ['domain'])).toBe(true);
    // La misma entidad la revisa el paso de siempre; un deal no lo mira nadie.
    expect(relatedCriteriaChanged([bigCompany], 'company', 'company', ['domain'])).toBe(false);
    expect(relatedCriteriaChanged([{ entity: 'deal', field: 'amount', op: 'gt', value: '1' }], 'contact', 'deal', ['amount'])).toBe(false);
    // Entrar o salir de una lista que miran los criterios también cuenta.
    expect(relatedCriteriaChanged([{ entity: 'company', field: '@list', op: 'equals', value: 'L1' }], 'contact', 'company', ['@list'])).toBe(true);
    expect(associationChanged([bigCompany], 'contact', ['company_id'])).toBe(true);
    expect(associationChanged([{ ...bigCompany, entity: 'contact' }], 'contact', ['company_id'])).toBe(false);
    expect(MAX_RELATED_RECHECK).toBeGreaterThan(0);
  });
});

describe('revisar criterios cuando cambia un registro asociado', () => {
  it('un contacto entra cuando su empresa empieza a cumplir; sin reinscripción, una vez', async () => {
    const ws = (await makeUser('rel-a')).id;
    const wf = await createWorkflow(ws, { name: 'Big', settings: { reenroll: false, filters: [bigCompany] }, triggers: criteria('contact'), actions: note });
    const co = await createCompany(ws, { name: 'Acme', domain: 'small.test' });
    const ana = await createContact(ws, { email: 'ana@rel.test', companyId: co.id });
    const other = await createContact(ws, { email: 'other@rel.test' });
    expect(await ids(ws, wf.id)).toEqual([]);
    await updateCompany(ws, co.id, { domain: 'big.test' });
    expect(await ids(ws, wf.id)).toEqual([ana.id]);
    await updateCompany(ws, co.id, { domain: 'small.test' });
    await updateCompany(ws, co.id, { domain: 'big2.test' });
    expect(await ids(ws, wf.id)).toEqual([ana.id]);
    expect(await ids(ws, wf.id)).not.toContain(other.id);
  });

  it('con reinscripción vuelve a entrar si cambió una propiedad de los criterios; otra propiedad no', async () => {
    const ws = (await makeUser('rel-b')).id;
    const wf = await createWorkflow(ws, { name: 'Big', settings: { reenroll: true, filters: [bigCompany] }, triggers: criteria('contact'), actions: note });
    const co = await createCompany(ws, { name: 'Acme', domain: 'big.test' });
    const ana = await createContact(ws, { email: 'ana@rel.test', companyId: co.id });
    expect(await ids(ws, wf.id)).toEqual([ana.id]);
    await updateCompany(ws, co.id, { name: 'Acme Inc' });
    expect(await ids(ws, wf.id)).toHaveLength(1);
    await updateCompany(ws, co.id, { domain: 'small.test' });
    expect(await ids(ws, wf.id)).toHaveLength(1);
    await updateCompany(ws, co.id, { domain: 'bigger.test' });
    expect(await ids(ws, wf.id)).toEqual([ana.id, ana.id]);
  });

  it('un contacto que pasa a otra empresa que cumple vuelve a entrar (con reinscripción)', async () => {
    const ws = (await makeUser('rel-c')).id;
    const wf = await createWorkflow(ws, { name: 'Big', settings: { reenroll: true, filters: [bigCompany] }, triggers: criteria('contact'), actions: note });
    const one = await createCompany(ws, { name: 'One', domain: 'big-one.test' });
    const small = await createCompany(ws, { name: 'Small', domain: 'small.test' });
    const two = await createCompany(ws, { name: 'Two', domain: 'big-two.test' });
    const ana = await createContact(ws, { email: 'ana@rel.test', companyId: one.id });
    expect(await ids(ws, wf.id)).toHaveLength(1);
    await updateContact(ws, ana.id, { companyId: small.id });
    await updateContact(ws, ana.id, { companyId: two.id });
    expect(await ids(ws, wf.id)).toEqual([ana.id, ana.id]);
  });

  it('un deal se revisa cuando cambia su empresa o su contacto', async () => {
    const ws = (await makeUser('rel-d')).id;
    const byCompany = await createWorkflow(ws, { name: 'Co', settings: { filters: [bigCompany] }, triggers: criteria('deal'), actions: note });
    const byContact = await createWorkflow(ws, {
      name: 'Ct',
      settings: { filters: [{ entity: 'contact', field: 'job_title', op: 'contains', value: 'ceo' }] },
      triggers: criteria('deal'),
      actions: note,
    });
    const co = await createCompany(ws, { name: 'Acme', domain: 'small.test' });
    const ana = await createContact(ws, { email: 'ana@rel.test', jobTitle: 'Sales' });
    const deal = await dealIn(ws, { companyId: co.id, contactIds: [ana.id] });
    expect(await ids(ws, byCompany.id)).toEqual([]);
    await updateCompany(ws, co.id, { domain: 'big.test' });
    expect(await ids(ws, byCompany.id)).toEqual([deal.id]);
    expect(await ids(ws, byContact.id)).toEqual([]);
    await updateContact(ws, ana.id, { jobTitle: 'CEO' });
    expect(await ids(ws, byContact.id)).toEqual([deal.id]);
  });

  it('una empresa mira su primer contacto: un cambio en otro contacto no la revisa', async () => {
    const ws = (await makeUser('rel-e')).id;
    const wf = await createWorkflow(ws, {
      name: 'CEO',
      settings: { filters: [{ entity: 'contact', field: 'job_title', op: 'contains', value: 'ceo' }] },
      triggers: criteria('company'),
      actions: note,
    });
    const co = await createCompany(ws, { name: 'Acme', domain: 'acme.test' });
    const first = await createContact(ws, { email: 'first@rel.test', companyId: co.id });
    const second = await createContact(ws, { email: 'second@rel.test', companyId: co.id });
    // El primero por fecha de alta (los dos se crean en el mismo segundo).
    await getDb().prepare("UPDATE crm_contacts SET created_at = '2020-01-01 00:00:00' WHERE id = ?").run(first.id);
    await updateContact(ws, second.id, { jobTitle: 'CEO' });
    expect(await ids(ws, wf.id)).toEqual([]);
    await updateContact(ws, first.id, { jobTitle: 'CEO' });
    expect(await ids(ws, wf.id)).toEqual([co.id]);
  });
});
