import { describe, expect, it } from 'vitest';
import { resolveSpeakers } from '@/lib/calls/metrics';

// Lado de cada hablante (equipo o cliente): un nombre de pila suelto puede ser
// alguien del equipo, pero un nombre completo con otro apellido es otra persona.
function sides(names: string[], internalNames: string[]) {
  const timeline = names.map((name, i) => ({ name, startMs: i * 10_000, endMs: i * 10_000 + 5000 }));
  const pieces = names.map((_, i) => ({ text: `piece ${i}`, startMs: i * 10_000 + 500, endMs: i * 10_000 + 4500, speaker: '' }));
  const { speakers } = resolveSpeakers(pieces, timeline, [], { internalNames, botName: 'Bot', unknownLabel: 'Speaker' });
  return Object.fromEntries(speakers.map((s) => [s.name, s.side]));
}

describe('calls speaker side by name', () => {
  it('a customer who shares only the first name with someone on the team is a customer', () => {
    expect(sides(['Juan García', 'Juan Pérez'], ['Juan García'])).toEqual({ 'Juan García': 'internal', 'Juan Pérez': 'external' });
  });

  it('still matches the first name alone, "(you)" tags and accents', () => {
    expect(sides(['Juan', 'Juan (vos)', 'Jose Garcia'], ['Juan García', 'José García'])).toEqual({
      Juan: 'internal',
      'Juan (vos)': 'internal',
      'Jose Garcia': 'internal',
    });
  });

  it('matches a longer name in Meet when the workspace only has the first name, or a middle name added', () => {
    expect(sides(['Ana López', 'Juan Martín García'], ['Ana', 'Juan Martín'])).toEqual({ 'Ana López': 'internal', 'Juan Martín García': 'internal' });
  });

  it('short first names and emails do not match by prefix', () => {
    expect(sides(['Al', 'ana@example.com'], ['Al Smith', 'Ana Ruiz'])).toEqual({ Al: 'external', 'ana@example.com': 'external' });
  });
});
