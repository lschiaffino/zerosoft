import { beforeEach, describe, expect, it } from 'vitest';
import { ackAlreadyApplied, ackDedupeSize, rememberAck, resetAckDedupe } from '@/lib/wa-ack-dedupe';

describe('wa-ack-dedupe', () => {
  beforeEach(() => resetAckDedupe());

  it('una tilde repetida o más baja que una aplicada no vuelve a la base', () => {
    expect(ackAlreadyApplied('lines:n1', 'M1', 'delivered')).toBe(false);
    rememberAck('lines:n1', 'M1', 'read');
    expect(ackAlreadyApplied('lines:n1', 'M1', 'read')).toBe(true);
    expect(ackAlreadyApplied('lines:n1', 'M1', 'delivered')).toBe(true);
    expect(ackAlreadyApplied('lines:n1', 'M1', 'sent')).toBe(true);
  });

  it('una tilde más alta sí pasa', () => {
    rememberAck('inbox:a1', 'M1', 'delivered');
    expect(ackAlreadyApplied('inbox:a1', 'M1', 'read')).toBe(false);
  });

  it('"escuchado" y "error" van siempre a la base', () => {
    rememberAck('inbox:a1', 'M1', 'read');
    expect(ackAlreadyApplied('inbox:a1', 'M1', 'read', true)).toBe(false);
    expect(ackAlreadyApplied('inbox:a1', 'M1', 'failed')).toBe(false);
  });

  it('separa por línea y por mensaje', () => {
    rememberAck('lines:n1', 'M1', 'read');
    expect(ackAlreadyApplied('lines:n2', 'M1', 'read')).toBe(false);
    expect(ackAlreadyApplied('lines:n1', 'M2', 'read')).toBe(false);
  });

  it('vence a la media hora', () => {
    rememberAck('lines:n1', 'M1', 'read', 0);
    expect(ackAlreadyApplied('lines:n1', 'M1', 'read', false, 29 * 60_000)).toBe(true);
    expect(ackAlreadyApplied('lines:n1', 'M1', 'read', false, 31 * 60_000)).toBe(false);
  });

  it('tiene tope de memoria', () => {
    for (let i = 0; i < 20_050; i++) rememberAck('lines:n1', `M${i}`, 'delivered');
    expect(ackDedupeSize()).toBe(20_000);
    expect(ackAlreadyApplied('lines:n1', 'M0', 'delivered')).toBe(false);
    expect(ackAlreadyApplied('lines:n1', 'M20049', 'delivered')).toBe(true);
  });
});
