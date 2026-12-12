import { describe, expect, it } from 'vitest';
import { cleanTerms, foldText, matchTrackers, termRegex, type KeywordTracker } from '@/lib/calls/trackers';
import { normalizeTrackers, settingsSchema } from '@/lib/calls/settings';

const speakers = [
  { id: 'rep', name: 'Lu Seller', side: 'internal' as const },
  { id: 'cus', name: 'Ana Prospect', side: 'external' as const },
];
const utterances = [
  { s: 'rep', t: 'Our pricing is per workspace.', a: 0, b: 1000 },
  { s: 'cus', t: 'The PRICE is too expensive for us.', a: 1000, b: 2000 },
  { s: 'cus', t: 'We plan to renew in March, and the renewal needs the CFO.', a: 2000, b: 3000 },
  { s: 'rep', t: 'La decisión la toma el comité?', a: 3000, b: 4000 },
  { s: 'ghost', t: 'Unpriced extras.', a: 4000, b: 5000 },
];

const tracker = (over: Partial<KeywordTracker>): KeywordTracker => ({ id: 'trk_1', name: 'T', terms: [], side: 'any', forms: false, ...over });

describe('termRegex', () => {
  it('matches whole words, folded, and phrases across spaces', () => {
    expect(termRegex('price', false).test(foldText('The PRICE is'))).toBe(true);
    expect(termRegex('price', false).test(foldText('pricing'))).toBe(false);
    expect(termRegex('price', false).test(foldText('unpriced'))).toBe(false);
    expect(termRegex('too expensive', false).test(foldText('it is too   expensive.'))).toBe(true);
    expect(termRegex('decision', false).test(foldText('La decisión'))).toBe(true);
    expect(termRegex('a.b', false).test('axb')).toBe(false);
  });

  it('with forms, matches words that start with the term but not inside a word', () => {
    expect(termRegex('renew', true).test('the renewal')).toBe(true);
    expect(termRegex('renew', true).test('renewing')).toBe(true);
    expect(termRegex('price', true).test('unpriced')).toBe(false);
  });
});

describe('matchTrackers', () => {
  it('finds each mention with its moment and speaker, once per line', () => {
    const [r] = matchTrackers([tracker({ terms: ['price', 'expensive'] })], utterances, speakers);
    expect(r.hits).toEqual([{ term: 'price', atMs: 1000, speakerId: 'cus', quote: 'The PRICE is too expensive for us.' }]);
  });

  it('filters by who says it', () => {
    const t = tracker({ terms: ['pricing', 'price'] });
    expect(matchTrackers([{ ...t, side: 'internal' }], utterances, speakers)[0].hits.map((h) => h.atMs)).toEqual([0]);
    expect(matchTrackers([{ ...t, side: 'external' }], utterances, speakers)[0].hits.map((h) => h.atMs)).toEqual([1000]);
    // Un hablante que no está en la lista cuenta como cliente.
    expect(matchTrackers([{ ...t, terms: ['unpriced'], side: 'external' }], utterances, speakers)[0].hits).toHaveLength(1);
  });

  it('word forms are opt-in', () => {
    expect(matchTrackers([tracker({ terms: ['renew'] })], utterances, speakers)[0].hits).toHaveLength(1);
    expect(matchTrackers([tracker({ terms: ['renewal'] })], utterances, speakers)[0].hits).toHaveLength(1);
    expect(matchTrackers([tracker({ terms: ['renewals'] })], utterances, speakers)[0].hits).toHaveLength(0);
    expect(matchTrackers([tracker({ terms: ['decisi'], forms: true })], utterances, speakers)[0].hits.map((h) => h.atMs)).toEqual([3000]);
  });

  it('returns every tracker, with no hits when nothing matches', () => {
    const res = matchTrackers([tracker({ id: 'a', terms: ['security'] }), tracker({ id: 'b', terms: ['CFO'] })], utterances, speakers);
    expect(res.map((r) => [r.id, r.hits.length])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });
});

describe('cleanTerms and normalizeTrackers', () => {
  it('trims, drops short and repeated terms (ignoring case and accents)', () => {
    expect(cleanTerms(['  Precio ', 'precio', 'PRECIO', 'x', '', 'decisión', 'decision', 'too   expensive'])).toEqual(['Precio', 'decisión', 'too expensive']);
  });

  it('keeps valid ids, gives new ones to new or repeated ids and defaults side and forms', () => {
    const keep = 'trk_0123456789abcdef01234567';
    const parsed = settingsSchema.parse({
      trackers: [
        { id: keep, name: ' Pricing ', terms: ['price', 'discount'] },
        { id: keep, name: 'Dup', terms: ['x1'], side: 'external', forms: true },
        { name: 'New', terms: ['security'] },
        { id: 'trk_evil', name: 'Bad id', terms: ['legal'] },
      ],
    });
    const out = normalizeTrackers(parsed.trackers!);
    expect(out[0]).toEqual({ id: keep, name: 'Pricing', terms: ['price', 'discount'], side: 'any', forms: false });
    expect(out[1].id).not.toBe(keep);
    expect(out[1]).toMatchObject({ side: 'external', forms: true });
    for (const t of out) expect(t.id).toMatch(/^trk_[a-f0-9]{24}$/);
    expect(new Set(out.map((t) => t.id)).size).toBe(4);
  });

  it('refuses a tracker without usable terms, and the schema caps sizes', () => {
    expect(() => normalizeTrackers([{ name: 'Empty', terms: [' ', 'x'] }])).toThrowError('tracker_without_terms');
    expect(settingsSchema.safeParse({ trackers: [{ name: '', terms: ['a b'] }] }).success).toBe(false);
    expect(settingsSchema.safeParse({ trackers: Array.from({ length: 31 }, () => ({ name: 'n', terms: ['ab'] })) }).success).toBe(false);
    expect(settingsSchema.safeParse({ trackers: [{ name: 'n', terms: ['ab'], side: 'everyone' }] }).success).toBe(false);
  });
});
