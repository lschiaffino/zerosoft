import { describe, expect, it } from 'vitest';
import type { Client, InStatement } from '@libsql/client';
import { runMigrations, type Migration } from '@/lib/schema/migrations';
import { isWriteBlocked } from '@/lib/db-errors';

/** El error que tira libsql cuando Turso bloquea las escrituras (sin datos de nadie). */
function blockedError(): Error {
  const err = new Error('BLOCKED: Operation was blocked: SQL write operations are forbidden (writes are blocked, do you need to upgrade your plan?)') as Error & {
    code: string;
    cause: unknown;
  };
  err.name = 'LibsqlError';
  err.code = 'BLOCKED';
  err.cause = { code: 'BLOCKED' };
  return err;
}

/** Cliente de mentira en solo lectura: los SELECT responden, cualquier otra sentencia tira BLOCKED. */
function readOnlyClient(applied: string[]) {
  const writes: string[] = [];
  const client = {
    async execute(stmt: InStatement) {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (/^\s*SELECT/i.test(sql)) return { rows: applied.map((id) => ({ id })), columns: ['id'] };
      writes.push(sql);
      throw blockedError();
    },
  } as unknown as Client;
  return { client, writes };
}

const noop = (id: string): Migration => ({ id, up: async () => {} }) as Migration;

describe('base con las escrituras bloqueadas', () => {
  it('reconoce el BLOCKED de Turso y no otros errores', () => {
    expect(isWriteBlocked(blockedError())).toBe(true);
    expect(isWriteBlocked({ code: 'X', cause: { code: 'BLOCKED' } })).toBe(true);
    expect(isWriteBlocked(new Error('SQLITE_CONSTRAINT: UNIQUE constraint failed'))).toBe(false);
    expect(isWriteBlocked(null)).toBe(false);
  });

  it('con todo migrado, arrancar no escribe nada (las lecturas siguen andando)', async () => {
    const { client, writes } = readOnlyClient(['a', 'b']);
    await expect(runMigrations(client, [noop('a'), noop('b')])).resolves.toEqual([]);
    expect(writes).toEqual([]);
  });

  it('con una migración pendiente, el BLOCKED sale y se reconoce', async () => {
    const { client } = readOnlyClient(['a']);
    const pending = { id: 'b', up: async (c: Client) => void (await c.execute('ALTER TABLE t ADD COLUMN x TEXT')) } as Migration;
    const err = await runMigrations(client, [noop('a'), pending]).catch((e: unknown) => e);
    expect(isWriteBlocked(err)).toBe(true);
  });
});
