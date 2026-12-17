/**
 * CRM workflows: "Copiar valor de propiedad" (Copy property value de HubSpot). Copia una
 * propiedad del registro inscripto (o de su contacto, empresa o deal) al mismo registro o a
 * todos sus asociados de un tipo, de fábrica o propia, y vacía si la fuente está vacía.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, updateCompany, updateDeal } from '@/lib/crm';
import { associateContactCompany, associateDealContact } from '@/lib/crm-assoc';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import { actionMissing, defaultActionConfig } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const one = async <T>(sql: string, ...args: unknown[]) => (await getDb().prepare(sql).get(...args)) as T;

describe('workflows: copiar valor de propiedad', () => {
  it('pide la propiedad de origen y la de destino', () => {
    expect(defaultActionConfig('copy_property')).toEqual({ fromEntity: 'contact', entity: 'contact' });
    expect(actionMissing('copy_property', { fromEntity: 'contact', entity: 'company' })).toEqual(['fromField', 'field']);
    expect(actionMissing('copy_property', { fromField: 'city', field: 'city' })).toEqual([]);
  });

  it('de una empresa a todos sus contactos y deals (de fábrica y propia)', async () => {
    const a = await makeUser('wf-copy');
    await createCustomField(a.id, { entity: 'companies', name: 'tier', label: 'Tier', type: 'text' });
    await createCustomField(a.id, { entity: 'contacts', name: 'account_tier', label: 'Account tier', type: 'text' });
    const co = await createCompany(a.id, { name: 'Acme', city: 'Rosario' });
    const other = await createCompany(a.id, { name: 'Other', city: 'Lima' });
    const c1 = await createContact(a.id, { email: 'c1@copy.test', companyId: co.id });
    const c2 = await createContact(a.id, { email: 'c2@copy.test' });
    await associateContactCompany(a.id, c2.id, co.id);
    const c3 = await createContact(a.id, { email: 'c3@copy.test', companyId: other.id });
    const p = await createPipeline(a.id, 'Sales');
    const s = (await createStage(a.id, p.id, { name: 'New' })) as { id: string };
    const d = await createDeal(a.id, { name: 'D', pipelineId: p.id, stageId: s.id, companyId: co.id });
    if (!d.ok) throw new Error('deal');

    const wf = await createWorkflow(a.id, {
      name: 'Copy',
      triggers: [{ type: 'company_updated', config: { field: 'custom.tier' } }],
      actions: [
        { type: 'copy_property', config: { fromEntity: 'company', fromField: 'city', entity: 'contact', field: 'city' } },
        { type: 'copy_property', config: { fromEntity: 'company', fromField: 'custom.tier', entity: 'contact', field: 'custom.account_tier' } },
        { type: 'copy_property', config: { fromEntity: 'company', fromField: 'custom.tier', entity: 'deal', field: 'next_step' } },
      ],
    });
    await updateCompany(a.id, co.id, { custom: { tier: 'Gold' } });
    const [run] = await listWorkflowRuns(a.id, wf.id, 10);
    expect(run.status, JSON.stringify(run)).toBe('done');
    for (const c of [c1, c2]) {
      const row = await one<{ city: string; custom: string }>('SELECT city, custom FROM crm_contacts WHERE id = ?', c.id);
      expect(row.city).toBe('Rosario');
      expect(JSON.parse(row.custom).account_tier).toBe('Gold');
    }
    // El contacto de otra empresa no se toca.
    expect((await one<{ city: string }>('SELECT city FROM crm_contacts WHERE id = ?', c3.id)).city).toBe('');
    expect((await one<{ next_step: string }>('SELECT next_step FROM crm_deals WHERE id = ?', d.deal.id)).next_step).toBe('Gold');
  });

  it('del contacto de un deal al propio deal, y de un deal a sus contactos', async () => {
    const a = await makeUser('wf-copy2');
    const p = await createPipeline(a.id, 'Sales');
    const s = (await createStage(a.id, p.id, { name: 'New' })) as { id: string };
    const c = await createContact(a.id, { email: 'buyer@copy.test', jobTitle: 'CFO' });
    const d = await createDeal(a.id, { name: 'Big', pipelineId: p.id, stageId: s.id, contactIds: [c.id] });
    if (!d.ok) throw new Error('deal');
    await associateDealContact(a.id, d.deal.id, c.id);
    const wf = await createWorkflow(a.id, {
      name: 'Deal copy',
      triggers: [{ type: 'deal_updated', config: { field: 'amount' } }],
      actions: [
        { type: 'copy_property', config: { fromEntity: 'contact', fromField: 'job_title', entity: 'deal', field: 'description' } },
        { type: 'copy_property', config: { fromEntity: 'deal', fromField: 'name', entity: 'contact', field: 'website' } },
      ],
    });
    await updateDeal(a.id, d.deal.id, { amount: 900 });
    const [run] = await listWorkflowRuns(a.id, wf.id, 10);
    expect(run.status).toBe('done');
    expect((await one<{ description: string }>('SELECT description FROM crm_deals WHERE id = ?', d.deal.id)).description).toBe('CFO');
    expect((await one<{ website: string }>('SELECT website FROM crm_contacts WHERE id = ?', c.id)).website).toBe('Big');
  });
});
