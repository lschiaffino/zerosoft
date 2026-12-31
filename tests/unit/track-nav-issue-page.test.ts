import { describe, expect, it } from 'vitest';
import { isIssuePage } from '@/components/track/trackNav';

// Atrás desde un issue marca su fila solo si se vuelve a una lista, no a otro issue (J/K).
describe('isIssuePage', () => {
  it('reconoce la página de un issue, con o sin idioma', () => {
    expect(isIssuePage('/en/app/track/issues/2558c00c-05cf-4330-92c3-872a6888de93')).toBe(true);
    expect(isIssuePage('/app/track/issues/abc')).toBe(true);
    expect(isIssuePage('/es/app/track/issue/ENG-12')).toBe(true);
  });

  it('las listas y tableros no son un issue', () => {
    expect(isIssuePage('/en/app/track/team/ENG')).toBe(false);
    expect(isIssuePage('/en/app/track/issues')).toBe(false);
    expect(isIssuePage('/en/app/track/my-tasks')).toBe(false);
    expect(isIssuePage('/pt/app/track/projects/p1')).toBe(false);
    expect(isIssuePage('/en/app/track/inbox')).toBe(false);
  });
});
