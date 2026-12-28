'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import RecordCombobox from './RecordCombobox';
import { searchAssociable } from './assocSearch';

interface MergeDealProps {
  /** El deal que queda. */
  dealId: string;
  name: string;
}

/** Panel "Fusionar deal": elige otro deal, lo suma a este y lo manda a la papelera. */
export default function MergeDeal({ dealId, name }: MergeDealProps) {
  const t = useTranslations('crm.deals.detail');
  const router = useRouter();
  const [dropId, setDropId] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onMerge() {
    if (!dropId) return;
    setBusy(true);
    setFailed(false);
    setDone(false);
    const res = await fetch('/api/crm/deals/merge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keepId: dealId, dropId }),
    }).catch(() => null);
    if (res?.ok) {
      router.refresh();
      setDropId('');
      setDone(true);
      setBusy(false);
      return;
    }
    setFailed(true);
    setBusy(false);
  }

  return (
    <div data-testid="merge-deal">
      <p className="muted">{t('mergeDesc', { name })}</p>
      <RecordCombobox
        inputClassName="input"
        options={[]}
        value={dropId}
        onChange={(id) => setDropId(id)}
        noneLabel={t('mergePick')}
        placeholder={t('mergePick')}
        ariaLabel={t('mergePick')}
        disabled={busy}
        search={async (q) =>
          (await searchAssociable('deals', q)).filter((h) => h.id !== dealId).map((h) => ({ value: h.id, label: h.name }))
        }
      />
      <div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          data-testid="merge-deal-confirm"
          onClick={onMerge}
          disabled={busy || !dropId}
        >
          {busy ? t('merging') : t('mergeButton')}
        </button>
      </div>
      {done && (
        <p className="muted" role="status" data-testid="merge-deal-done">
          {t('merged')}
        </p>
      )}
      {failed && (
        <p className="form-error" role="alert">
          {t('mergeError')}
        </p>
      )}
    </div>
  );
}
