import { describe, expect, it } from 'vitest';
import { clusterTopics, topicKeywords } from '@/lib/agents-topics';

const root = (text: string) => [...topicKeywords(text).keys()];

describe('agents topics: singular and plural share a root', () => {
  it('folds Spanish -ión / -iones', () => {
    expect(root('devolución')).toEqual(root('devoluciones'));
    expect(root('opinión')).toEqual(root('opiniones'));
  });

  it('folds Portuguese -ção / -ções and -são / -sões', () => {
    expect(root('devolução')).toEqual(root('devoluções'));
    expect(root('versão')).toEqual(root('versões'));
    expect(root('ação')).toEqual(root('ações'));
    expect(root('opinião')).toEqual(root('opiniões'));
  });

  it('leaves other -oes words alone', () => {
    expect(root('shoes')).toEqual(root('shoe'));
  });

  it('keeps the simple -s plural as before', () => {
    expect(root('precios')).toEqual(root('precio'));
    expect(root('prices')).toEqual(['price']);
    expect(root('address')).toEqual(['address']);
  });

  it('groups "devolución" and "devoluciones" in one topic', () => {
    const { topics, other } = clusterTopics([
      { text: 'Quiero hacer una devolución', handedOff: false },
      { text: 'Cómo funcionan las devoluciones', handedOff: true },
      { text: 'Plazo para devoluciones', handedOff: false },
    ]);
    expect(topics.map((t) => [t.keyword, t.count, t.handoffs])).toEqual([['devoluciones', 3, 1]]);
    expect(other).toBe(0);
  });
});
