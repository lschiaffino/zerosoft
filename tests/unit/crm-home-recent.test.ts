import { describe, expect, it } from 'vitest';
import { CRM_RECENT_HOME_MAX, recentHomeItems, recentHomeSkeletonCount, recentMetaDisplay } from '@/components/crm/recentHome';
import type { CrmRecentRow } from '@/lib/crm-recent-shared';

const label = (kind: string) => kind.toUpperCase();

describe('recentHomeItems', () => {
  const rows: CrmRecentRow[] = [
    { kind: 'deal', id: 'd1', label: 'Big deal', meta: 'USD 1200' },
    { kind: 'contact', id: 'c1', label: 'Ana Pérez', meta: 'ana@example.com' },
    { kind: 'company', id: 'co1', label: 'Acme', meta: '' },
  ];

  it('keeps the order, puts the type on its own and the detail without it', () => {
    expect(recentHomeItems(rows, label)).toEqual([
      { label: 'Big deal', meta: '$1,200', kind: 'DEAL', href: '/app/crm/deals/d1' },
      { label: 'Ana Pérez', meta: 'ana@example.com', kind: 'CONTACT', href: '/app/crm/contacts/c1' },
      { label: 'Acme', meta: '', kind: 'COMPANY', href: '/app/crm/companies/co1' },
    ]);
  });

  it('stops at the home limit, which is more than ⌘K shows', () => {
    const many: CrmRecentRow[] = Array.from({ length: 12 }, (_, i) => ({ kind: 'contact', id: `c${i}`, label: `P${i}`, meta: '' }));
    const items = recentHomeItems(many, label);
    expect(items).toHaveLength(CRM_RECENT_HOME_MAX);
    expect(items.map((i) => i.href)).toEqual(many.slice(0, CRM_RECENT_HOME_MAX).map((r) => `/app/crm/contacts/${r.id}`));
    expect(CRM_RECENT_HOME_MAX).toBeGreaterThan(5);
  });

  it('encodes the id in the link', () => {
    expect(recentHomeItems([{ kind: 'deal', id: 'a_b-1', label: 'x', meta: '' }], label)[0].href).toBe('/app/crm/deals/a_b-1');
  });

  it('gives nothing for nothing', () => {
    expect(recentHomeItems([], label)).toEqual([]);
  });
});

describe('recentMetaDisplay', () => {
  it('formats a deal amount like the rest of the home, in the locale', () => {
    expect(recentMetaDisplay('deal', 'USD 1200', 'en')).toBe('$1,200');
    expect(recentMetaDisplay('deal', 'EUR 99.5', 'en')).toBe('€100');
    expect(recentMetaDisplay('deal', 'ARS 1500000', 'es')).toMatch(/1\.500\.000/);
  });

  it('leaves anything else as it came', () => {
    expect(recentMetaDisplay('deal', '', 'en')).toBe('');
    expect(recentMetaDisplay('deal', '1200', 'en')).toBe('1200');
    expect(recentMetaDisplay('company', 'USD 1200', 'en')).toBe('USD 1200');
    expect(recentMetaDisplay('contact', 'ana@example.com', 'en')).toBe('ana@example.com');
  });
});

describe('recentHomeSkeletonCount', () => {
  it('shows one loading row per stored record, up to the limit, and none without records', () => {
    expect(recentHomeSkeletonCount('')).toBe(0);
    expect(recentHomeSkeletonCount('contact:a,deal:b')).toBe(2);
    expect(recentHomeSkeletonCount(Array.from({ length: 12 }, (_, i) => `contact:c${i}`).join(','))).toBe(CRM_RECENT_HOME_MAX);
  });
});
