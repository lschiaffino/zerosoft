import { describe, expect, it } from 'vitest';
import { emptyDefinition, shuffleChoices } from '@/lib/forms/engine';
import type { Question } from '@/lib/forms/types';

const choices = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, label: `Option ${i}` }));
const q = (id: string, randomize?: boolean): Question => ({ id, ref: id, type: 'choice', title: id, description: '', required: false, choices, randomize });

describe('shuffleChoices', () => {
  const def = { ...emptyDefinition('en'), questions: [q('a', true), q('b')] };

  it('keeps every option and leaves other questions alone', () => {
    const out = shuffleChoices(def, 7);
    expect(out.questions[0].choices!.map((c) => c.id).sort()).toEqual(choices.map((c) => c.id).sort());
    expect(out.questions[1].choices).toEqual(choices);
  });

  it('is deterministic per seed and differs across seeds', () => {
    const order = (s: number) => shuffleChoices(def, s).questions[0].choices!.map((c) => c.id).join();
    expect(order(7)).toBe(order(7));
    expect(new Set([1, 2, 3, 4, 5].map(order)).size).toBeGreaterThan(1);
  });

  it('returns the same definition when nothing is randomized', () => {
    const plain = { ...def, questions: [q('b')] };
    expect(shuffleChoices(plain, 1)).toBe(plain);
  });

  it('does not mutate the original', () => {
    shuffleChoices(def, 3);
    expect(def.questions[0].choices).toEqual(choices);
  });

  it('keeps pinned and exclusive options at the end, in their original order', () => {
    const mixed = [
      { id: 'other', label: 'Other', pinned: true },
      ...choices,
      { id: 'none', label: 'None', exclusive: true },
      { id: 'idk', label: "I don't know", pinned: true },
    ];
    const pinnedDef = { ...def, questions: [{ ...q('p', true), choices: mixed }] };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const ids = shuffleChoices(pinnedDef, seed).questions[0].choices!.map((c) => c.id);
      expect(ids.slice(-3)).toEqual(['other', 'none', 'idk']);
      expect(ids.slice(0, -3).sort()).toEqual(choices.map((c) => c.id).sort());
    }
  });

  it('ignores pinned when the question is not randomized', () => {
    const list = [{ id: 'other', label: 'Other', pinned: true }, ...choices];
    const plain = { ...def, questions: [{ ...q('p'), choices: list }] };
    expect(shuffleChoices(plain, 4).questions[0].choices!.map((c) => c.id)).toEqual(list.map((c) => c.id));
  });
});
