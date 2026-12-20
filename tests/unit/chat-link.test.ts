import { describe, expect, it } from 'vitest';
import { inboxThreadUrl, linesChatUrl } from '@/lib/chat-link';

describe('chat links', () => {
  const origin = 'https://zerosoft.ai';
  it('keeps the language of the screen', () => {
    expect(linesChatUrl('grc_1', { origin, pathname: '/es/app/lines/inbox/grc_9' })).toBe('https://zerosoft.ai/es/app/lines/inbox/grc_1');
    expect(inboxThreadUrl('ibt_1', { origin, pathname: '/pt/app/inbox' })).toBe('https://zerosoft.ai/pt/app/inbox?t=ibt_1');
  });
  it('works without a language prefix', () => {
    expect(linesChatUrl('a b', { origin, pathname: '/app/lines/inbox' })).toBe('https://zerosoft.ai/app/lines/inbox/a%20b');
    expect(inboxThreadUrl('x', { origin, pathname: '/' })).toBe('https://zerosoft.ai/app/inbox?t=x');
  });
});
