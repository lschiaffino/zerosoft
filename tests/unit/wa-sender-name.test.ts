import { describe, expect, it } from 'vitest';
import { groupSenderName } from '@/lib/wa-sender-name';

describe('groupSenderName', () => {
  it('el nombre agendado va tal cual, aunque haya escrito con otro', () => {
    expect(groupSenderName({ name: 'Beto agendado' }, 'Beto perfil')).toEqual({ name: 'Beto agendado', push: false });
  });

  it('sin agendar: el nombre de perfil con el que escribió, marcado con ~', () => {
    expect(groupSenderName({ name: 'Ana perfil', pushName: true }, 'Ana nueva')).toEqual({ name: 'Ana nueva', push: true });
    expect(groupSenderName({ name: 'Ana perfil', pushName: true }, '')).toEqual({ name: 'Ana perfil', push: true });
    expect(groupSenderName({ name: '' }, 'Ana')).toEqual({ name: 'Ana', push: true });
  });

  it('sin saber nada de la persona no marca nada', () => {
    expect(groupSenderName(undefined, 'Ana')).toEqual({ name: 'Ana', push: false });
  });

  it('un número no lleva ~', () => {
    expect(groupSenderName({ name: '', pushName: true }, '+1 555 000 1002')).toEqual({ name: '+1 555 000 1002', push: false });
    expect(groupSenderName({ name: '' }, '')).toEqual({ name: '', push: false });
  });
});
