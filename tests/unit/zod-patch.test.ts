import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { keepMissing, patchOf } from '@/lib/zod-patch';

const schema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  size: z.number().catch(3),
  tags: z.array(z.string()).default([]),
});

describe('zod-patch', () => {
  it('patchOf leaves out the keys the request did not send', () => {
    expect(Object.keys(patchOf(schema).parse({}))).toEqual([]);
    expect(patchOf(schema).parse({ tags: ['a'] })).toStrictEqual({ tags: ['a'] });
  });

  it('patchOf still validates and falls back on .catch for bad values', () => {
    expect(patchOf(schema).safeParse({ name: '' }).success).toBe(false);
    expect(patchOf(schema).parse({ size: 'big' })).toStrictEqual({ size: 3 });
  });

  it('keepMissing keeps a missing key missing and applies the default to nothing else', () => {
    const s = z.object({ list: keepMissing(z.array(z.string()).default([])) });
    expect(Object.keys(s.parse({}))).toEqual([]);
    expect(s.parse({ list: ['x'] })).toEqual({ list: ['x'] });
  });
});
