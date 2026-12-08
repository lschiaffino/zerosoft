import { describe, expect, it } from 'vitest';
import { checkAnswer, emptyDefinition, shuffleChoices, toggleMultiChoice } from '@/lib/forms/engine';
import type { Question } from '@/lib/forms/types';

const choices = [
  { id: 'a', label: 'A' },
  { id: 'b', label: 'B' },
  { id: 'none', label: 'None', exclusive: true },
  { id: 'c', label: 'C' },
  { id: 'd', label: 'D' },
  { id: 'e', label: 'E' },
];
const q: Question = { id: 'q1', ref: 'q1', type: 'multi_choice', title: 'q', description: '', required: false, choices, randomize: true };

describe('exclusive option in a multiple choice', () => {
  it('picking it clears the others and picking another clears it', () => {
    expect(toggleMultiChoice(q, ['a', 'b'], 'none')).toEqual(['none']);
    expect(toggleMultiChoice(q, ['none'], 'a')).toEqual(['a']);
    expect(toggleMultiChoice(q, ['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleMultiChoice(q, ['none'], 'none')).toEqual([]);
  });

  it('the server refuses it together with another option', () => {
    expect(checkAnswer(q, ['none']).value).toEqual(['none']);
    expect(checkAnswer(q, ['none', 'a']).error).toBe('invalid_option');
    expect(checkAnswer(q, ['a', 'b']).value).toEqual(['a', 'b']);
  });

  it('stays at the end when options are randomized', () => {
    const def = { ...emptyDefinition('en'), questions: [q] };
    for (const seed of [1, 2, 3, 4]) {
      const out = shuffleChoices(def, seed).questions[0].choices!;
      expect(out[out.length - 1].id).toBe('none');
      expect(out).toHaveLength(choices.length);
    }
  });
});
