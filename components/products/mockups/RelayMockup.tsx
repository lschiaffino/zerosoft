import { useTranslations } from 'next-intl';

const small = { fontSize: 12, color: 'var(--brand-gray-2)' } as const;
const mono = { fontFamily: 'var(--font-data)', fontSize: 12, lineHeight: 1.6, overflowWrap: 'anywhere' } as const;

/** Relay: el pedido que manda un mensaje, su respuesta y las entregas del webhook. */
export default function RelayMockup() {
  const t = useTranslations('pages.mockups.relay');
  const rows = [
    ['groups.message.sent', '200', t('delivered'), 'var(--ok-ink)'],
    ['groups.message.received', '200', t('delivered'), 'var(--ok-ink)'],
    ['groups.message.received', '503', t('retrying'), 'var(--warn-ink)'],
  ] as const;
  return (
    <div className="mk" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
      <div aria-hidden="true" style={{ ...mono, background: '#111315', color: '#e6e6e6', padding: 12, border: '1px solid var(--line)' }}>
        <div>POST /api/v1/groups/messages</div>
        <div>{`{ "from": "num_8f2a", "to": "+15555550100",`}</div>
        <div>{`  "body": "${t('body')}" }`}</div>
        <div style={{ color: '#8ce99a' }}>{`201 { "status": "sent" }`}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--line)', background: 'var(--brand-white)' }}>
        {rows.map(([event, code, status, color], i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderTop: i ? '1px solid var(--line)' : 0, minWidth: 0 }}>
            <span style={{ ...mono, minWidth: 0 }}>{event}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...small, whiteSpace: 'nowrap' }}>
              <i style={{ width: 8, height: 8, background: color, display: 'inline-block' }} />
              {code} · {status}
            </span>
          </div>
        ))}
      </div>
      <span style={{ alignSelf: 'flex-end', padding: '6px 10px', background: 'var(--accent)', color: 'var(--on-accent, #fff)', fontSize: 13 }} aria-hidden="true">
        {t('send')}
      </span>
    </div>
  );
}
