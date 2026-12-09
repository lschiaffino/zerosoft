import { describe, expect, it } from 'vitest';
import { pickTriageTeam } from '@/lib/track-triage-target';

const team = (id: string, extra: Partial<{ status: string; triage_enabled: number; triage_count: number }> = {}) => ({
  id,
  status: 'active',
  triage_enabled: 0,
  triage_count: 0,
  ...extra,
});

describe('pickTriageTeam (G T sin team pedido)', () => {
  it('prefiere el primero con issues esperando', () => {
    const teams = [team('a', { triage_enabled: 1 }), team('b', { triage_count: 3 }), team('c', { triage_count: 1 })];
    expect(pickTriageTeam(teams)?.id).toBe('b');
  });

  it('si nadie tiene issues esperando, el primero con triage prendido', () => {
    expect(pickTriageTeam([team('a'), team('b', { triage_enabled: 1 })])?.id).toBe('b');
  });

  it('si no, el primero activo; ignora los archivados', () => {
    expect(pickTriageTeam([team('x', { status: 'archived', triage_count: 5 }), team('a')])?.id).toBe('a');
  });

  it('sin teams activos devuelve null', () => {
    expect(pickTriageTeam([team('x', { status: 'archived' })])).toBeNull();
    expect(pickTriageTeam([])).toBeNull();
  });
});
