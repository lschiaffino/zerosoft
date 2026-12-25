import { afterEach, describe, expect, it, vi } from 'vitest';
import { absoluteBoardUrl, absoluteItemUrl, boardUsesSubdomain } from '@/lib/board-urls';

// El subdominio del board es opt-in: sin FEEDBACK_HOST, canonical, sitemap y
// links de emails van al sitio (un subdominio sin DNS deja URLs muertas).
describe('board-urls', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('sin FEEDBACK_HOST usa el sitio aunque sea zerosoft.ai', () => {
    vi.stubEnv('FEEDBACK_HOST', '');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://zerosoft.ai');
    expect(boardUsesSubdomain()).toBe(false);
    expect(absoluteBoardUrl('pt')).toBe('https://zerosoft.ai/pt/feedback-board');
    expect(absoluteBoardUrl('en', '/roadmap')).toBe('https://zerosoft.ai/en/feedback-board/roadmap');
  });

  it('con FEEDBACK_HOST usa el subdominio sin el prefijo', () => {
    vi.stubEnv('FEEDBACK_HOST', 'feedback.example.com');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://example.com');
    expect(boardUsesSubdomain()).toBe(true);
    expect(absoluteBoardUrl('es', '/roadmap')).toBe('https://feedback.example.com/es/roadmap');
    expect(absoluteItemUrl('en', '00000000-0000-0000-0000-000000000000', 'Hola')).toMatch(
      /^https:\/\/feedback\.example\.com\/en\/i\//,
    );
  });
});
