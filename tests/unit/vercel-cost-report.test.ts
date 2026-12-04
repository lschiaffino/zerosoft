import { describe, expect, it } from 'vitest';
import { buildReport, parseCharges, recommend, renderReport, type Charge, type CostReport, type Deploy } from '@/lib/vercel-cost-report';

const day = (d: string) => ({ periodStart: `${d}T08:00:00.000Z`, periodEnd: `${new Date(Date.parse(`${d}T08:00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T08:00:00.000Z` });
const charge = (d: string, service: string, project: string | null, cost: number, quantity = 1, unit = 'minute'): Charge => ({ ...day(d), service, project, cost, quantity, unit });

describe('informe de gasto en Vercel: parseCharges', () => {
  it('lee el NDJSON de cargos FOCUS y saltea líneas rotas', () => {
    const ndjson = [
      JSON.stringify({ BilledCost: 40.82, ChargePeriodStart: '2026-11-28T08:00:00.000Z', ChargePeriodEnd: '2026-11-29T08:00:00.000Z', ServiceName: 'Build CPU Minutes', ConsumedQuantity: 11662, ConsumedUnit: 'minute', Tags: { ProjectId: 'prj_1', ProjectName: 'zerosoftware.ai' } }),
      '{roto',
      JSON.stringify({ BilledCost: 0.13, ChargePeriodStart: '2026-11-28T08:00:00.000Z', ChargePeriodEnd: '2026-11-29T08:00:00.000Z', ServiceName: 'Blob Storage Size', ConsumedQuantity: 5.6, ConsumedUnit: 'GB', Tags: {} }),
      '',
    ].join('\n');
    expect(parseCharges(ndjson)).toEqual([
      { periodStart: '2026-11-28T08:00:00.000Z', periodEnd: '2026-11-29T08:00:00.000Z', service: 'Build CPU Minutes', project: 'zerosoftware.ai', cost: 40.82, quantity: 11662, unit: 'minute' },
      { periodStart: '2026-11-28T08:00:00.000Z', periodEnd: '2026-11-29T08:00:00.000Z', service: 'Blob Storage Size', project: null, cost: 0.13, quantity: 5.6, unit: 'GB' },
    ]);
  });
});

describe('informe de gasto en Vercel: buildReport', () => {
  const charges: Charge[] = [
    // 7 días anteriores a $10 por día de builds y $1 de CDN.
    ...['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'].flatMap((d) => [
      charge(d, 'Build CPU Minutes', 'zerosoftware.ai', 10),
      charge(d, 'CDN Requests', 'zerosoftware.ai', 1, 1000, 'Requests'),
    ]),
    charge('2026-11-28', 'Build CPU Minutes', 'zerosoftware.ai', 40, 11662),
    charge('2026-11-28', 'CDN Requests', 'zerosoftware.ai', 1, 50_000, 'Requests'),
    charge('2026-11-28', 'Blob Storage Size', null, 0.13, 5.6, 'GB'),
    // El día en curso todavía no terminó: no entra.
    charge('2026-11-29', 'Build CPU Minutes', 'zerosoftware.ai', 30),
  ];
  const t = (iso: string) => Date.parse(iso);
  const deploys: Deploy[] = [
    ...Array.from({ length: 50 }, (_, i) => ({ project: 'zerosoftware.ai', target: 'production' as const, state: 'READY', createdAt: t('2026-11-28T09:00:00Z') + i * 60_000, buildMs: 600_000 })),
    { project: 'zerosoftware.ai', target: 'preview', state: 'READY', createdAt: t('2026-11-28T10:00:00Z'), buildMs: 540_000 },
    { project: 'zerosoftware.ai', target: 'production', state: 'ERROR', createdAt: t('2026-11-28T11:00:00Z'), buildMs: null },
    // Fuera del día.
    { project: 'zerosoftware.ai', target: 'production', state: 'READY', createdAt: t('2026-11-29T09:00:00Z'), buildMs: 600_000 },
  ];
  const report = buildReport(charges, deploys, new Date('2026-11-29T11:30:00Z')) as CostReport;

  it('toma el último día de facturación completo (hora de Los Ángeles)', () => {
    expect(report.day).toBe('2026-11-28');
    expect(report.total).toBeCloseTo(41.13);
    expect(report.avg7).toBeCloseTo(11);
    expect(report.buildCost).toBe(40);
  });

  it('separa por servicio y por proyecto, de mayor a menor', () => {
    expect(report.services.map((s) => s.name)).toEqual(['Build CPU Minutes', 'CDN Requests', 'Blob Storage Size']);
    expect(report.projects.map((p) => [p.name, p.cost])).toEqual([
      ['zerosoftware.ai', 41],
      ['(sin proyecto)', 0.13],
    ]);
    expect(report.projects[0].avg7).toBeCloseTo(11);
  });

  it('cuenta los deploys del día', () => {
    expect(report.deploys).toMatchObject({ production: 51, preview: 1, errors: 1, byProject: { 'zerosoftware.ai': 52 } });
    expect(report.deploys.avgBuildMin).toBeCloseTo((50 * 10 + 9) / 51);
  });

  it('con muchos builds de producción, recomienda revisar la tanda', () => {
    expect(report.recommendation).toMatch(/51 builds de producción/);
  });

  it('sin un día completo no hay informe', () => {
    expect(buildReport(charges.filter((c) => c.periodStart.startsWith('2026-11-29')), [], new Date('2026-11-29T11:30:00Z'))).toBeNull();
  });
});

describe('informe de gasto en Vercel: recommend', () => {
  const base: CostReport = {
    day: '2026-11-28', periodStart: '', periodEnd: '', total: 10, avg7: 10, buildCost: 0, recommendation: '',
    services: [{ name: 'Fast Data Transfer', cost: 6, quantity: 100, unit: 'GB' }],
    projects: [{ name: 'wikiprompt', cost: 6, avg7: 3, top: [{ name: 'Fast Data Transfer', cost: 6, quantity: 100, unit: 'GB' }] }],
    deploys: { production: 8, preview: 0, errors: 0, avgBuildMin: 10, byProject: {} },
  };
  it('avisa si alguna rama arma previews', () => {
    expect(recommend({ ...base, buildCost: 7, deploys: { ...base.deploys, preview: 3 } })).toMatch(/3 builds de preview/);
  });
  it('si los builds ya están en tanda pero siguen pesando, propone achicar el build', () => {
    expect(recommend({ ...base, total: 8, buildCost: 6 })).toMatch(/prebuilt/);
  });
  it('si no, nombra lo que más pesó, el proyecto y el salto contra el promedio', () => {
    expect(recommend({ ...base, total: 20 })).toBe('Lo que más pesó: Fast Data Transfer ($6.00, sobre todo wikiprompt). El total subió 100 % contra el promedio de 7 días.');
  });
});

describe('informe de gasto en Vercel: renderReport', () => {
  it('arma asunto, texto y HTML escapado', () => {
    const r: CostReport = {
      day: '2026-11-28', periodStart: '', periodEnd: '', total: 41.13, avg7: 11, buildCost: 40, recommendation: 'Revisar <vercel.json>',
      services: [{ name: 'Build CPU Minutes', cost: 40, quantity: 11662, unit: 'minute' }],
      projects: [{ name: 'zerosoftware.ai', cost: 41, avg7: 11, top: [{ name: 'Build CPU Minutes', cost: 40, quantity: 11662, unit: 'minute' }] }],
      deploys: { production: 51, preview: 1, errors: 1, avgBuildMin: 9.8, byProject: {} },
    };
    const mail = renderReport(r);
    expect(mail.subject).toBe('Vercel 2026-11-28: $41.13 (+274 %)');
    expect(mail.text).toContain('Build CPU Minutes: $40.00 (11.7K minute)');
    expect(mail.text).toContain('Deploys: 51 de producción, 1 de preview, 1 con error; build promedio 9.8 min.');
    expect(mail.html).toContain('Revisar &lt;vercel.json&gt;');
    expect(mail.html).not.toContain('<vercel.json>');
  });
});
