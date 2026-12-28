import { useTranslations } from 'next-intl';

const ROWS = [
  ['r1', 'var(--accent)'],
  ['r2', 'var(--ok-ink)'],
  ['r3', 'var(--warn-ink)'],
] as const;

const small = { fontSize: 12, color: 'var(--brand-gray-2)' } as const;

/** Crew: tareas en paralelo con su rama y estado, y la terminal de la que corre. */
export default function CrewMockup() {
  const t = useTranslations('pages.mockups.crew');
  return (
    <div className="mk" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--line)', background: 'var(--brand-white)' }}>
        {ROWS.map(([r, color], i) => (
          <div key={r} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderTop: i ? '1px solid var(--line)' : 0, minWidth: 0 }}>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <strong style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{t(`${r}title`)}</strong>
              <span style={{ ...small, fontFamily: 'var(--font-data)', overflowWrap: 'anywhere' }}>{t(`${r}branch`)}</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...small, whiteSpace: 'nowrap' }}>
              <i style={{ width: 8, height: 8, background: color, display: 'inline-block' }} />
              {t(`${r}status`)}
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden="true" style={{ background: '#111315', color: '#e6e6e6', fontFamily: 'var(--font-data)', fontSize: 12, lineHeight: 1.6, padding: 12, border: '1px solid var(--line)', overflowWrap: 'anywhere' }}>
        <div>{t('term1')}</div>
        <div>{t('term2')}</div>
        <div>{t('term3')}</div>
      </div>
      <span style={{ alignSelf: 'flex-end', padding: '6px 10px', background: 'var(--accent)', color: 'var(--on-accent, #fff)', fontSize: 13 }} aria-hidden="true">
        {t('pr')}
      </span>
    </div>
  );
}
