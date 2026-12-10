// @vitest-environment happy-dom
/**
 * CRM, lógica condicional en los formularios de alta: la dependiente aparece
 * y desaparece en vivo al cambiar la controladora, y ofrece solo las opciones
 * de la regla. Datos inventados.
 */
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ResolvedCreateField } from '@/lib/crm-create-form-shared';

const t = Object.assign((key: string) => key, { has: () => false });
vi.mock('next-intl', () => ({ useTranslations: () => t, useLocale: () => 'en' }));
vi.mock('@/components/crm/CrmViewer', () => ({ useCrmOptions: () => ({ choices: () => [] }) }));

const { default: CreateFormFields } = await import('@/components/crm/CreateFormFields');

afterEach(cleanup);

const fields: ResolvedCreateField[] = [
  { key: 'custom.plan', required: false, custom: { name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro', 'Enterprise'] } },
  {
    key: 'custom.seats',
    required: true,
    custom: { name: 'seats', label: 'Seats', type: 'number', options: [], show: [{ controller: 'plan', values: ['Pro', 'Enterprise'], options: null }] },
  },
  {
    key: 'custom.region',
    required: false,
    custom: {
      name: 'region',
      label: 'Region',
      type: 'select',
      options: ['East', 'West', 'North'],
      show: [
        { controller: 'plan', values: ['Pro'], options: ['East', 'West'] },
        { controller: 'plan', values: ['Enterprise'], options: null },
      ],
    },
  },
];

function renderForm() {
  return render(createElement('form', null, createElement(CreateFormFields, { entity: 'contacts', fields, variant: 'quick', idPrefix: 'qc' })));
}

describe('CreateFormFields con reglas condicionales', () => {
  it('muestra la dependiente según la controladora, en vivo', async () => {
    renderForm();
    const plan = screen.getByTestId('create-field-custom.plan').querySelector('select')!;
    expect(screen.queryByTestId('create-field-custom.seats')).toBeNull();
    expect(screen.queryByTestId('create-field-custom.region')).toBeNull();

    fireEvent.change(plan, { target: { value: 'Pro' } });
    expect(await screen.findByTestId('create-field-custom.seats')).toBeTruthy();
    const region = screen.getByTestId('create-field-custom.region').querySelector('select')!;
    expect([...region.options].map((o) => o.value)).toEqual(['', 'East', 'West']);

    fireEvent.change(plan, { target: { value: 'Enterprise' } });
    const regionAll = (await screen.findByTestId('create-field-custom.region')).querySelector('select')!;
    expect([...regionAll.options].map((o) => o.value)).toEqual(['', 'East', 'West', 'North']);

    fireEvent.change(plan, { target: { value: 'Free' } });
    await vi.waitFor(() => expect(screen.queryByTestId('create-field-custom.seats')).toBeNull());
  });
});
