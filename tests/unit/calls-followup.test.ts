import { afterEach, describe, expect, it, vi } from 'vitest';
import { followUpLang, greetingName, MAILTO_MAX, mailtoHref, plainFollowUp } from '@/lib/calls/followup';
import { draftFollowUp } from '@/lib/calls/ai';
import { DEFAULT_SETTINGS, hasExternalAttendee, isExternalAttendee } from '@/lib/calls/types';

const analysis = {
  summary: 'Ana needs a cheaper recorder. The CFO signs above five thousand. We agreed on a proposal.',
  nextSteps: [
    { text: 'Send the proposal', owner: 'Lu', due: 'Friday' },
    { text: 'Review it with the CFO', owner: '', due: '' },
    { text: 'Book a demo for the team', owner: '', due: '' },
    { text: 'Share the security doc', owner: '', due: '' },
  ],
};

const base = {
  title: 'Discovery with Acme',
  analysis,
  firstLines: ['Thanks for joining, Ana.'],
  recipientNames: ['Ana Prospect'],
  senderName: 'Lu Seller',
  shareUrl: null,
  style: 'recap' as const,
  lang: 'en' as const,
};

describe('plainFollowUp', () => {
  it('greets the only recipient by first name, recaps, lists next steps and signs', () => {
    const d = plainFollowUp(base);
    expect(d.subject).toBe('Follow-up: Discovery with Acme');
    expect(d.body.startsWith('Hi Ana,')).toBe(true);
    expect(d.body).toContain(analysis.summary);
    expect(d.body).toContain('- Send the proposal (Friday)');
    expect(d.body).toContain('- Share the security doc');
    expect(d.body.trim().endsWith('Lu Seller')).toBe(true);
    expect(d.body).not.toContain('Recording');
  });

  it('short style keeps two sentences and three next steps', () => {
    const d = plainFollowUp({ ...base, style: 'short' });
    expect(d.body).toContain('Ana needs a cheaper recorder. The CFO signs above five thousand.');
    expect(d.body).not.toContain('We agreed on a proposal.');
    expect(d.body).toContain('- Book a demo for the team');
    expect(d.body).not.toContain('Share the security doc');
    expect(d.body.length).toBeLessThan(plainFollowUp(base).body.length);
  });

  it('adds the recording link only when the call is shared', () => {
    expect(plainFollowUp({ ...base, shareUrl: 'https://x.test/en/call/tok' }).body).toContain('Recording of the call: https://x.test/en/call/tok');
  });

  it('falls back to the first lines without an analysis and writes in the call language', () => {
    const d = plainFollowUp({ ...base, analysis: null, recipientNames: [], lang: 'es' });
    expect(d.subject).toBe('Seguimiento: Discovery with Acme');
    expect(d.body.startsWith('Hola:')).toBe(true);
    expect(d.body).toContain('Thanks for joining, Ana.');
    expect(d.body).not.toContain('Próximos pasos');
  });
});

describe('helpers', () => {
  it('greetingName only with one clear recipient', () => {
    expect(greetingName(['Ana Prospect'])).toBe('Ana');
    expect(greetingName(['Ana', 'Bo'])).toBe('');
    expect(greetingName(['  '])).toBe('');
  });

  it('followUpLang maps to en, es or pt', () => {
    expect(followUpLang('es-AR')).toBe('es');
    expect(followUpLang('pt')).toBe('pt');
    expect(followUpLang('fr')).toBe('en');
    expect(followUpLang(null)).toBe('en');
  });

  it('mailtoHref encodes recipients, subject and body', () => {
    const href = mailtoHref({ to: ['ana@acme.example', 'bo+x@acme.example'], subject: 'Hi & bye', body: 'Line 1\nLine 2' });
    expect(href).toBe('mailto:ana%40acme.example,bo%2Bx%40acme.example?subject=Hi%20%26%20bye&body=Line%201%0ALine%202');
    expect(mailtoHref({ to: [], subject: 's', body: 'b' })).toBe('mailto:?subject=s&body=b');
    expect(mailtoHref({ to: [], subject: '', body: 'x'.repeat(MAILTO_MAX) }).length).toBeGreaterThan(MAILTO_MAX);
  });

  it('isExternalAttendee matches hasExternalAttendee', () => {
    const members = new Set(['bo@team.example']);
    const own = 'lu@team.example';
    expect(isExternalAttendee({ name: '', email: 'bo@team.example' }, own, members)).toBe(false);
    expect(isExternalAttendee({ name: '', email: 'cy@team.example' }, own, members)).toBe(false);
    expect(isExternalAttendee({ name: '', email: 'LU@team.example' }, own, members)).toBe(false);
    expect(isExternalAttendee({ name: 'Ana', email: 'ana@acme.example' }, own, members)).toBe(true);
    expect(isExternalAttendee({ name: '', email: 'x@gmail.com' }, 'y@gmail.com', new Set())).toBe(true);
    expect(isExternalAttendee({ name: '', email: '' }, own, members)).toBe(false);
    expect(hasExternalAttendee([{ name: '', email: 'cy@team.example' }, { name: '', email: 'ana@acme.example' }], own, members)).toBe(true);
  });
});

describe('draftFollowUp with CALLS_AI_FAKE', () => {
  afterEach(() => vi.unstubAllEnvs());
  const utterances = [
    { s: 'a', t: 'Thanks for joining, Ana.', a: 0, b: 1000 },
    { s: 'b', t: 'Our CFO signs anything above five thousand.', a: 1000, b: 2000 },
  ];
  const speakers = [
    { id: 'a', name: 'Lu Seller', side: 'internal' as const },
    { id: 'b', name: 'Ana Prospect', side: 'external' as const },
  ];

  it('builds the draft without a model', async () => {
    vi.stubEnv('CALLS_AI_FAKE', '1');
    const d = await draftFollowUp({ ws: 'w', title: 'Demo', utterances, speakers, analysis, recipientNames: ['Ana Prospect'], senderName: 'Lu', shareUrl: null, style: 'recap', language: 'pt', costTier: DEFAULT_SETTINGS.costTier });
    expect(d.subject).toBe('Acompanhamento: Demo');
    expect(d.body.startsWith('Olá Ana,')).toBe(true);
  });

  it('refuses a call without a transcript', async () => {
    vi.stubEnv('CALLS_AI_FAKE', '1');
    await expect(
      draftFollowUp({ ws: 'w', title: 'Demo', utterances: [], speakers, analysis: null, recipientNames: [], senderName: 'Lu', shareUrl: null, style: 'recap', language: 'en', costTier: 'economy' }),
    ).rejects.toMatchObject({ code: 'empty_transcript' });
  });
});
