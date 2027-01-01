import { describe, expect, it } from 'vitest';
import { CHANGELOG_PAGE_SIZE, changelogPage, changelogPagePath, parseChangelogPage } from '@/lib/changelog-pagination';

describe('paginación del changelog', () => {
  it('lee ?page= y rechaza lo que no es una página', () => {
    expect(parseChangelogPage(undefined)).toBe(1);
    expect(parseChangelogPage('3')).toBe(3);
    expect(parseChangelogPage(['2', '5'])).toBe(2);
    for (const bad of ['0', '-1', '1.5', 'abc', '', '01', '999999']) expect(parseChangelogPage(bad), bad).toBeNull();
  });

  it('corta en páginas, la más nueva primero, y una página de más no existe', () => {
    const items = Array.from({ length: CHANGELOG_PAGE_SIZE * 2 + 3 }, (_, i) => i);
    expect(changelogPage(items, 1)).toEqual({ items: items.slice(0, CHANGELOG_PAGE_SIZE), page: 1, pages: 3 });
    expect(changelogPage(items, 3)?.items).toEqual(items.slice(CHANGELOG_PAGE_SIZE * 2));
    expect(changelogPage(items, 4)).toBeNull();
  });

  it('sin versiones (filtro vacío) la página 1 existe y está vacía', () => {
    expect(changelogPage([], 1)).toEqual({ items: [], page: 1, pages: 1 });
    expect(changelogPage([], 2)).toBeNull();
  });

  it('la página 1 no lleva parámetro y el filtro se conserva', () => {
    expect(changelogPagePath('/en/changelog', 1)).toBe('/en/changelog');
    expect(changelogPagePath('/en/changelog', 2)).toBe('/en/changelog?page=2');
    expect(changelogPagePath('/es/changelog', 1, 'crm')).toBe('/es/changelog?product=crm');
    expect(changelogPagePath('/es/changelog', 3, 'crm')).toBe('/es/changelog?product=crm&page=3');
  });
});
