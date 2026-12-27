'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { DqFixTarget, DqKind } from '@/lib/crm-data-quality';

type Props = { label: string } & ({ mode: 'one'; target: DqFixTarget } | { mode: 'kind'; kind: DqKind });

/**
 * CRM › Calidad de datos: aplica la corrección sugerida a un campo, o a todos
 * los de un tipo, y vuelve a pedir la página. El servidor recalcula la
 * sugerencia del valor guardado.
 */
export default function DataQualityFix(props: Props) {
  const t = useTranslations('crm.dataQuality');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/crm/data-quality', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(props.mode === 'one' ? { targets: [props.target] } : { kind: props.kind }),
      });
      const data = (await res.json().catch(() => null)) as { fixed?: number; failed?: number } | null;
      if (!res.ok || !data) setError(t('fixError'));
      else if (data.failed && !data.fixed) setError(t('fixFailed'));
      startTransition(() => router.refresh());
    } catch {
      setError(t('fixError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="crm-dq-fix">
      <button
        type="button"
        className={props.mode === 'kind' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
        onClick={run}
        disabled={busy}
        aria-busy={busy || undefined}
        data-testid={props.mode === 'kind' ? 'crm-dq-fix-all' : 'crm-dq-fix'}
      >
        {props.label}
      </button>
      {error && (
        <span className="form-error crm-dq-fix-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
