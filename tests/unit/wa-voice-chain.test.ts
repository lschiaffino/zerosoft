import { describe, expect, it } from 'vitest';
import { nextVoiceInRun } from '@/lib/wa-voice-chain';

describe('nextVoiceInRun', () => {
  const voice = new Set(['a', 'b', 'c', 'e']);
  const isVoice = (id: string) => voice.has(id);
  const ids = ['a', 'b', 'c', 'txt', 'e'];

  it('la nota de voz que sigue sin nada en el medio', () => {
    expect(nextVoiceInRun(ids, 'a', isVoice)).toBe('b');
    expect(nextVoiceInRun(ids, 'b', isVoice)).toBe('c');
  });

  it('otro mensaje en el medio corta la tanda', () => {
    expect(nextVoiceInRun(ids, 'c', isVoice)).toBeNull();
  });

  it('la última de la conversación, o una que no está, no sigue con nada', () => {
    expect(nextVoiceInRun(ids, 'e', isVoice)).toBeNull();
    expect(nextVoiceInRun(ids, 'zz', isVoice)).toBeNull();
    expect(nextVoiceInRun([], 'a', isVoice)).toBeNull();
  });
});
