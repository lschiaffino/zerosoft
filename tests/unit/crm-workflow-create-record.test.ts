/**
 * CRM workflows: acción "Crear un registro" (como "Create record" de HubSpot)
 * para contactos, empresas, leads y registros de objetos propios. El registro
 * nuevo queda asociado al registro inscripto y toma su owner; un email que ya
 * tiene otro contacto no crea nada y deja un código corto.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { createObject } from '@/lib/crm-objects';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import { actionMissing, defaultActionConfig } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const db = () => getDb();

async function lastResult(ws: string, wfId: string): Promise<{ ok: boolean; error?: string } | undefined> {
  const [run] = await listWorkflowRuns(ws, wfId, 5);
  const out = JSON.parse(String((run as unknown as { output?: string }).output ?? '{}')) as { results?: Array<{ ok: boolean; error?: string }> };
  return out.results?.[0];
}

describe('acción crear un registro: catálogo', () => {
  it('arranca como contacto y pide lo mínimo de cada objeto', () => {
    expect(defaultActionConfig('create_record')).toMatchObject({ object: 'contact', email: '' });
    expect(actionMissing('create_record', { object: 'contact', email: '' })).toEqual(['email']);
    expect(actionMissing('create_record', { object: 'contact', email: '{{contact.email}}' })).toEqual([]);
    expect(actionMissing('create_record', { object: 'company', name: ' ' })).toEqual(['name']);
    expect(actionMissing('create_record', { object: 'lead' })).toEqual([]);
    expect(actionMissing('create_record', { object: 'custom', objectId: '', name: '' })).toEqual(['objectId', 'name']);
    expect(actionMissing('create_record', { object: 'deal' })).toEqual(['object']);
  });
});

describe('acción crear un registro: corre en el workflow', () => {
  it('crea un contacto asociado a la empresa del registro, con el owner; un email tomado no crea nada', async () => {
    const ws = (await makeUser('wf-rec-contact')).id;
    const wf = await createWorkflow(ws, {
      name: 'Asistente',
      triggers: [{ type: 'company_created' }],
      actions: [{ type: 'create_record', config: { object: 'contact', email: 'ops@{{company.name}}.test', firstName: 'Ops', lastName: '{{company.name}}' } }],
    });
    const company = await createCompany(ws, { name: 'acme', ownerId: ws });
    const created = (await db()
      .prepare('SELECT first_name, last_name, email, company_id, owner_id FROM crm_contacts WHERE user_id = ? AND email = ?')
      .get(ws, 'ops@acme.test')) as Record<string, unknown> | undefined;
    expect(created).toEqual({ first_name: 'Ops', last_name: 'acme', email: 'ops@acme.test', company_id: company.id, owner_id: ws });
    expect(await lastResult(ws, wf.id)).toMatchObject({ ok: true });

    // Otra empresa con el mismo nombre: el email ya es de otro contacto.
    await createCompany(ws, { name: 'acme' });
    const n = (await db().prepare('SELECT COUNT(*) AS n FROM crm_contacts WHERE user_id = ?').get(ws)) as { n: number };
    expect(n.n).toBe(1);
    expect(await lastResult(ws, wf.id)).toMatchObject({ ok: false, error: 'email_taken' });
  });

  it('un email inválido después de reemplazar las variables no crea nada', async () => {
    const ws = (await makeUser('wf-rec-bademail')).id;
    const wf = await createWorkflow(ws, {
      name: 'Roto',
      triggers: [{ type: 'company_created' }],
      actions: [{ type: 'create_record', config: { object: 'contact', email: '{{contact.email}}' } }],
    });
    await createCompany(ws, { name: 'Sin contactos' });
    const n = (await db().prepare('SELECT COUNT(*) AS n FROM crm_contacts WHERE user_id = ?').get(ws)) as { n: number };
    expect(n.n).toBe(0);
    expect(await lastResult(ws, wf.id)).toMatchObject({ ok: false });
  });

  it('crea una empresa asociada al contacto inscripto, con el dominio limpio', async () => {
    const ws = (await makeUser('wf-rec-company')).id;
    await createWorkflow(ws, {
      name: 'Empresa',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'create_record', config: { object: 'company', name: 'Casa de {{contact.firstName}}', domain: 'https://www.Casa-Ana.test/home' } }],
    });
    const c = await createContact(ws, { firstName: 'Ana', email: 'ana@personal.test', ownerId: ws });
    const co = (await db().prepare('SELECT id, name, domain, owner_id FROM crm_companies WHERE user_id = ? AND name = ?').get(ws, 'Casa de Ana')) as
      | { id: string; name: string; domain: string; owner_id: string }
      | undefined;
    expect(co).toMatchObject({ domain: 'casa-ana.test', owner_id: ws });
    const link = await db().prepare('SELECT 1 FROM crm_contact_companies WHERE contact_id = ? AND company_id = ?').get(c.id, co!.id);
    expect(link).toBeTruthy();
  });

  it('crea una empresa desde un deal y la asocia al deal', async () => {
    const ws = (await makeUser('wf-rec-deal-company')).id;
    await createWorkflow(ws, {
      name: 'Empresa del deal',
      triggers: [{ type: 'deal_created' }],
      actions: [{ type: 'create_record', config: { object: 'company', name: 'Cliente {{deal.name}}' } }],
    });
    const pipeline = await createPipeline(ws, 'Sales');
    const stage = (await createStage(ws, pipeline.id, { name: 'New' })) as { id: string };
    const res = await createDeal(ws, { name: 'Gamma', pipelineId: pipeline.id, stageId: stage.id });
    if (!res.ok) throw new Error(res.reason);
    const link = await db()
      .prepare('SELECT 1 FROM crm_deal_companies dc JOIN crm_companies c ON c.id = dc.company_id WHERE dc.deal_id = ? AND c.name = ?')
      .get(res.deal.id, 'Cliente Gamma');
    expect(link).toBeTruthy();
  });

  it('crea un lead con el nombre del contacto, asociado a él y a su empresa, en la primera etapa abierta', async () => {
    const ws = (await makeUser('wf-rec-lead')).id;
    await createWorkflow(ws, {
      name: 'Lead',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'create_record', config: { object: 'lead', name: '' } }],
    });
    const company = await createCompany(ws, { name: 'Beta' });
    const c = await createContact(ws, { firstName: 'Bruno', lastName: 'Lead', email: 'b@lead.test', companyId: company.id, ownerId: ws });
    const lead = (await db()
      .prepare('SELECT l.name, l.contact_id, l.company_id, l.owner_id, s.kind FROM crm_leads l JOIN crm_lead_stages s ON s.id = l.stage_id WHERE l.user_id = ?')
      .get(ws)) as Record<string, unknown> | undefined;
    expect(lead).toEqual({ name: 'Bruno Lead', contact_id: c.id, company_id: company.id, owner_id: ws, kind: 'open' });
  });

  it('crea un registro de un objeto propio asociado al contacto y la empresa; uno de otro workspace falla', async () => {
    const ws = (await makeUser('wf-rec-custom')).id;
    const other = (await makeUser('wf-rec-custom-other')).id;
    const made = await createObject(ws, { singular: 'Proyecto', plural: 'Proyectos' });
    const foreign = await createObject(other, { singular: 'Ajeno', plural: 'Ajenos' });
    if (!made.ok || !foreign.ok) throw new Error('object');
    await createWorkflow(ws, {
      name: 'Proyecto',
      triggers: [{ type: 'contact_created' }],
      actions: [
        { type: 'create_record', config: { object: 'custom', objectId: made.object.id, name: 'Alta {{contact.email}}' } },
        { type: 'create_record', config: { object: 'custom', objectId: foreign.object.id, name: 'X' } },
      ],
    });
    const company = await createCompany(ws, { name: 'Delta' });
    const c = await createContact(ws, { email: 'p@obj.test', companyId: company.id, ownerId: ws });
    const rec = (await db().prepare('SELECT id, name, owner_id, object_id FROM crm_object_records WHERE user_id = ?').all(ws)) as Array<{
      id: string;
      name: string;
      owner_id: string;
      object_id: string;
    }>;
    expect(rec.map((r) => [r.name, r.owner_id, r.object_id])).toEqual([['Alta p@obj.test', ws, made.object.id]]);
    const links = (await db().prepare('SELECT entity, entity_id FROM crm_object_links WHERE record_id = ? ORDER BY entity').all(rec[0].id)) as Array<{
      entity: string;
      entity_id: string;
    }>;
    expect(links).toEqual([
      { entity: 'company', entity_id: company.id },
      { entity: 'contact', entity_id: c.id },
    ]);
    const foreignCount = (await db().prepare('SELECT COUNT(*) AS n FROM crm_object_records WHERE user_id = ?').get(other)) as { n: number };
    expect(foreignCount.n).toBe(0);
  });
});
