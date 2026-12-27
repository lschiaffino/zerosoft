import { useTranslations } from 'next-intl';

const STEPS = [
  ['s1', 'var(--ok-ink)'],
  ['s2', 'var(--warn-ink)'],
  ['s3', 'var(--warn-ink)'],
  ['s4', 'var(--brand-gray-2)'],
] as const;

const small = { fontSize: 12, color: 'var(--brand-gray-2)' } as const;
const bar = (w: string) => ({ height: 8, width: w, background: 'var(--line)' }) as const;
// El divisor del panel del agente va como sombra (izquierda y arriba): al lado de la página se ve a la
// izquierda; apilado a 390 px, arriba. El otro lado cae sobre un borde que ya existe.

/**
 * Browser: una página abierta y, al lado, el panel del agente. El contenido de la
 * página entra como datos, nunca como órdenes, y cada paso dice si corre, pregunta
 * o se descarta. Boceto: el agente está en desarrollo.
 */
export default function BrowserMockup() {
  const t = useTranslations('pages.mockups.browser');
  return (
    <div className="mk" style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      <div style={{ display: 'flex', gap: 6, padding: '8px 12px 0', borderBottom: '1px solid var(--line)', minWidth: 0, overflow: 'hidden' }}>
        <span style={{ padding: '6px 10px', border: '1px solid var(--line)', borderBottom: 0, background: 'var(--brand-white)', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
          {t('tab')}
        </span>
        <span style={{ padding: '6px 10px', ...small, whiteSpace: 'nowrap' }}>{t('asleep')}</span>
        <span style={{ padding: '6px 10px', ...small, whiteSpace: 'nowrap' }}>{t('asleep')}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', minWidth: 0 }}>
        <div aria-hidden="true" style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
          <strong style={{ fontSize: 18 }}>{t('title')}</strong>
          <span style={bar('92%')} />
          <span style={bar('86%')} />
          <span style={bar('90%')} />
          <span style={bar('60%')} />
          <span style={{ ...small, marginTop: 6 }}>{t('blocked')}</span>
        </div>
        <div style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 16, boxShadow: '-1px 0 0 var(--line), 0 -1px 0 var(--line)', background: 'var(--brand-white)' }}>
          <strong style={{ fontSize: 14 }}>{t('agent')}</strong>
          <span style={{ fontSize: 13, padding: '8px 10px', border: '1px solid var(--line)', overflowWrap: 'anywhere' }}>{t('ask')}</span>
          <span style={{ ...small, overflowWrap: 'anywhere' }}>{t('untrusted')}</span>
          <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--line)' }}>
            {STEPS.map(([s, color], i) => (
              <div key={s} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', borderTop: i ? '1px solid var(--line)' : 0, minWidth: 0 }}>
                <span style={{ fontSize: 13, minWidth: 0, overflowWrap: 'anywhere' }}>{t(`${s}`)}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...small, whiteSpace: 'nowrap' }}>
                  <i style={{ width: 8, height: 8, background: color, display: 'inline-block' }} />
                  {t(`${s}status`)}
                </span>
              </div>
            ))}
          </div>
          <span style={{ ...small, overflowWrap: 'anywhere' }}>{t('local')}</span>
        </div>
      </div>
    </div>
  );
}
