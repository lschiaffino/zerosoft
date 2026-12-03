import { describe, expect, it } from 'vitest';
import { nextBatchAt, planDeploy } from '../../scripts/deploy-plan.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const dep = (id: string, sha: string | null, state: string, createdAt: number) => ({ id, sha, state, createdAt });

describe('deploys por tanda: planDeploy', () => {
  it('no construye si zerosoft.ai ya sirve main', () => {
    expect(planDeploy({ mainSha: A, servedSha: A, deployments: [] })).toEqual({ action: 'live' });
  });

  it('construye main si el dominio sirve otro commit y no hay nada en curso', () => {
    expect(planDeploy({ mainSha: A, servedSha: B, deployments: [dep('d1', B, 'READY', 1)] })).toEqual({ action: 'create' });
  });

  it('espera un build en curso antes de lanzar otro (dos a la vez terminan en desorden)', () => {
    expect(planDeploy({ mainSha: A, servedSha: B, deployments: [dep('d1', B, 'READY', 1), dep('d2', B, 'BUILDING', 2)] })).toEqual({ action: 'wait', id: 'd2', sameSha: false });
    expect(planDeploy({ mainSha: A, servedSha: B, deployments: [dep('d3', A, 'QUEUED', 3)] })).toEqual({ action: 'wait', id: 'd3', sameSha: true });
  });

  it('promueve sin construir si main ya está construido pero el dominio sirve otro', () => {
    expect(planDeploy({ mainSha: A, servedSha: B, deployments: [dep('d1', B, 'READY', 1), dep('d2', A, 'READY', 2)] })).toEqual({ action: 'promote', id: 'd2' });
  });

  it('un build de main que falló se vuelve a construir', () => {
    expect(planDeploy({ mainSha: A, servedSha: B, deployments: [dep('d2', A, 'ERROR', 2)] })).toEqual({ action: 'create' });
  });

  it('forzado: construye aunque el dominio ya sirva main, pero igual espera lo que está en curso', () => {
    expect(planDeploy({ mainSha: A, servedSha: A, deployments: [dep('d1', A, 'READY', 1)], force: true })).toEqual({ action: 'create' });
    expect(planDeploy({ mainSha: A, servedSha: A, deployments: [dep('d1', A, 'BUILDING', 1)], force: true })).toEqual({ action: 'wait', id: 'd1', sameSha: true });
  });

  it('si /api/version no responde, construye', () => {
    expect(planDeploy({ mainSha: A, servedSha: null, deployments: [] })).toEqual({ action: 'create' });
  });
});

describe('deploys por tanda: nextBatchAt', () => {
  it('es el minuto 7 de la próxima hora par (UTC)', () => {
    expect(nextBatchAt(new Date('2026-11-29T14:00:00Z')).toISOString()).toBe('2026-11-29T14:07:00.000Z');
    expect(nextBatchAt(new Date('2026-11-29T14:07:00Z')).toISOString()).toBe('2026-11-29T16:07:00.000Z');
    expect(nextBatchAt(new Date('2026-11-29T15:30:00Z')).toISOString()).toBe('2026-11-29T16:07:00.000Z');
    expect(nextBatchAt(new Date('2026-11-29T23:10:00Z')).toISOString()).toBe('2026-11-30T00:07:00.000Z');
  });
});
