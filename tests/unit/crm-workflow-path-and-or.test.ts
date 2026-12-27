/**
 * CRM workflows: varias condiciones dentro de un camino de la rama "cada una con
 * su propiedad" (la rama de filtro Y/O de HubSpot), unidas con Y (todas) u O
 * (alguna). Cada condición mira su propia propiedad del registro o de su
 * contacto, empresa o deal.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact } from '@/lib/crm';
import { createWorkflow } from '@/lib/crm-workflows';
import { MAX_PATH_CONDITIONS, branchPaths, conditionsReachOtherEntity, pathConditions, pickCriteriaPath } from '@/lib/crm-workflow-rules';
import { actionMissing } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const values = (v: Record<string, unknown>) => (c: { entity: string; field?: string }) => v[`${c.entity}.${c.field}`];

describe('condiciones Y/O dentro de un camino: reglas puras', () => {
  it('lee las condiciones extra, limpia las inválidas y deja Y por defecto', () => {
    const [p] = branchPaths({
      mode: 'criteria',
      paths: [
        {
          id: 'a',
          entity: 'contact',
          field: 'city',
          op: 'equals',
          value: 'Rosario',
          more: [{ entity: 'company', field: ' industry ', op: 'contains', value: 'soft' }, 'basura', { entity: 'planeta', field: 'x', op: 'raro', value: 'y' }],
        },
      ],
    });
    expect(p.join).toBe('and');
    expect(p.more).toEqual([
      { entity: 'company', field: 'industry', op: 'contains', value: 'soft' },
      { entity: 'contact', field: 'x', op: 'equals', value: 'y' },
    ]);
    expect(pathConditions(p).conditions).toHaveLength(3);
    // Sin condiciones extra no hay join; el modo de una sola propiedad las ignora.
    expect(branchPaths({ mode: 'criteria', paths: [{ id: 'a', field: 'city', op: 'is_set', more: [], join: 'or' }] })[0]).toEqual({
      id: 'a',
      op: 'is_set',
      entity: 'contact',
      field: 'city',
    });
    expect(branchPaths({ mode: 'paths', paths: [{ id: 'a', op: 'is_set', more: [{ field: 'x' }] }] })[0]).toEqual({ id: 'a', op: 'is_set' });
  });

  it('corta en MAX_PATH_CONDITIONS condiciones por camino', () => {
    const more = Array.from({ length: 30 }, (_, i) => ({ field: `f${i}`, op: 'is_set' }));
    const [p] = branchPaths({ mode: 'criteria', paths: [{ id: 'a', field: 'city', op: 'is_set', more }] });
    expect(pathConditions(p).conditions).toHaveLength(MAX_PATH_CONDITIONS);
  });

  it('Y pide todas, O alguna; gana el primer camino que se cumple', () => {
    const paths = branchPaths({
      mode: 'criteria',
      paths: [
        { id: 'y', entity: 'contact', field: 'city', op: 'equals', value: 'Rosario', more: [{ entity: 'company', field: 'industry', op: 'equals', value: 'Software' }] },
        {
          id: 'o',
          entity: 'contact',
          field: 'job_title',
          op: 'contains',
          value: 'ceo',
          join: 'or',
          more: [{ entity: 'deal', field: 'amount', op: 'gt', value: '1000' }],
        },
      ],
    });
    expect(pickCriteriaPath(paths, values({ 'contact.city': 'Rosario', 'company.industry': 'software' }))).toBe('path:y');
    // Falta la empresa: el Y no se cumple; el O tampoco (sin cargo ni deal).
    expect(pickCriteriaPath(paths, values({ 'contact.city': 'Rosario' }))).toBe('none');
    // El O se cumple con una sola de sus condiciones.
    expect(pickCriteriaPath(paths, values({ 'contact.city': 'Rosario', 'deal.amount': 5000 }))).toBe('path:o');
    expect(pickCriteriaPath(paths, values({ 'contact.job_title': 'CEO & founder' }))).toBe('path:o');
  });

  it('una condición extra sin propiedad deja el camino sin cumplirse y falta al guardar', () => {
    const config = {
      mode: 'criteria',
      paths: [{ id: 'a', entity: 'contact', field: 'city', op: 'is_set', join: 'or', more: [{ entity: 'contact', field: '', op: 'is_set' }] }],
    };
    expect(actionMissing('branch', config)).toEqual(['paths']);
    expect(pickCriteriaPath(branchPaths(config), () => 'x')).toBe('none');
    // Y una condición que compara sin valor también falta.
    expect(actionMissing('branch', { ...config, paths: [{ ...config.paths[0], more: [{ field: 'state', op: 'equals', value: ' ' }] }] })).toEqual(['paths']);
    expect(actionMissing('branch', { ...config, paths: [{ ...config.paths[0], more: [{ field: 'state', op: 'equals', value: 'BA' }] }] })).toEqual([]);
  });

  it('una condición extra sobre otra entidad cuenta como mirar otro registro', () => {
    const wf = (more: Array<Record<string, unknown>>) => ({
      actions: [{ type: 'branch', config: { mode: 'criteria', paths: [{ id: 'a', entity: 'contact', field: 'city', op: 'is_set', more }] } }],
    });
    expect(conditionsReachOtherEntity(wf([{ entity: 'contact', field: 'state', op: 'is_set' }]), 'contact')).toBe(false);
    expect(conditionsReachOtherEntity(wf([{ entity: 'deal', field: 'amount', op: 'is_set' }]), 'contact')).toBe(true);
  });
});

describe('condiciones Y/O dentro de un camino: corre en el workflow', () => {
  it('manda el contacto por el camino cuyas condiciones Y u O se cumplen, mirando su empresa', async () => {
    const ws = (await makeUser('wf-path-and-or')).id;
    await createWorkflow(ws, {
      name: 'Y/O',
      triggers: [{ type: 'contact_created' }],
      actions: [
        {
          type: 'branch',
          config: {
            mode: 'criteria',
            paths: [
              { id: 'y', entity: 'contact', field: 'city', op: 'equals', value: 'Rosario', more: [{ entity: 'company', field: 'industry', op: 'equals', value: 'Software' }] },
              { id: 'o', entity: 'contact', field: 'job_title', op: 'equals', value: 'CEO', join: 'or', more: [{ entity: 'company', field: 'industry', op: 'equals', value: 'Retail' }] },
            ],
          },
        },
        { type: 'create_task', config: { subject: 'Y', when: 'path:y' } },
        { type: 'create_task', config: { subject: 'O', when: 'path:o' } },
        { type: 'create_task', config: { subject: 'Ninguno', when: 'none' } },
      ],
    });
    const soft = await createCompany(ws, { name: 'Soft', industry: 'Software' });
    const retail = await createCompany(ws, { name: 'Shop', industry: 'Retail' });
    const both = await createContact(ws, { email: 'y@andor.test', city: 'Rosario', companyId: soft.id });
    const onlyCity = await createContact(ws, { email: 'c@andor.test', city: 'Rosario', companyId: retail.id });
    const nothing = await createContact(ws, { email: 'n@andor.test', city: 'Córdoba' });
    const subjects = async (contactId: string) =>
      ((await getDb()
        .prepare("SELECT subject FROM crm_activities WHERE user_id = ? AND contact_id = ? AND type = 'task'")
        .all(ws, contactId)) as Array<{ subject: string }>).map((r) => r.subject);
    expect(await subjects(both.id)).toEqual(['Y']);
    // Rosario pero en una empresa de Retail: el Y no se cumple y el O sí (por la empresa).
    expect(await subjects(onlyCity.id)).toEqual(['O']);
    expect(await subjects(nothing.id)).toEqual(['Ninguno']);
  });
});
