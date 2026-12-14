'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ChatDto } from '@/lib/groups';
import { PHONE_CHECK_MAX, parsePhoneList, splitPhoneList } from '@/lib/groups-new-chat-shared';
import { Modal, api, useErrorText } from './dialog-kit';
import { formatWaPhone } from './wa/format';

type Status = 'on' | 'off' | 'unknown';
interface CheckRow {
  phone: string;
  status: Status;
}

const BADGE: Record<Status, string> = { on: 'badge badge-ok', off: 'badge badge-bad', unknown: 'badge badge-warn' };
const LABEL = { on: 'statusOn', off: 'statusOff', unknown: 'statusUnknown' } as const;

/**
 * "Agregar por número" del envío masivo: pegar una lista de teléfonos, ver
 * cuáles tienen WhatsApp en la línea elegida (sin mandarle nada a nadie),
 * copiar los que no y sumar los que sí como destinatarios (abre su chat 1:1,
 * como "Chat nuevo").
 */
export default function PhoneCheckDialog({
  open,
  numberId,
  onClose,
  onAdd,
}: {
  open: boolean;
  numberId: string;
  onClose: () => void;
  onAdd: (chats: ChatDto[], failed: number) => void;
}) {
  const t = useTranslations('groups.broadcasts.phoneCheck');
  const tc = useTranslations('groups.common');
  const errText = useErrorText();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<CheckRow[] | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const on = rows?.filter((r) => r.status === 'on') ?? [];
  const off = rows?.filter((r) => r.status === 'off') ?? [];
  const unknown = rows?.filter((r) => r.status === 'unknown') ?? [];

  function close() {
    if (busy) return;
    setRows(null);
    setInvalid([]);
    setError('');
    setCopied(false);
    onClose();
  }

  async function check() {
    setError('');
    const values = splitPhoneList(text);
    const parsed = parsePhoneList(values);
    if (parsed.phones.length === 0) return setError(errText('invalid_phones'));
    if (parsed.phones.length > PHONE_CHECK_MAX) return setError(errText('too_many_phones'));
    setBusy(true);
    const res = await api<{ rows: CheckRow[]; invalid: string[] }>('/api/groups/phone-check', { body: { numberId, phones: values } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    setRows(res.data.rows);
    setInvalid(res.data.invalid);
  }

  async function add() {
    if (on.length === 0) return;
    setError('');
    setBusy(true);
    const res = await api<{ chats: ChatDto[]; failed: string[] }>('/api/groups/phone-check', { body: { numberId, phones: on.map((r) => r.phone), open: true } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    onAdd(res.data.chats, res.data.failed.length);
    setText('');
    setRows(null);
    setInvalid([]);
    setCopied(false);
    onClose();
  }

  async function copyOff() {
    await navigator.clipboard?.writeText(off.map((r) => `+${r.phone}`).join('\n')).catch(() => undefined);
    setCopied(true);
  }

  const foot = rows ? (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => setRows(null)} disabled={busy}>
        {t('edit')}
      </button>
      {off.length > 0 && (
        <button type="button" className="btn btn-secondary" onClick={() => void copyOff()} data-testid="phone-check-copy-off">
          {copied ? t('copied') : t('copyOff')}
        </button>
      )}
      {on.length > 0 ? (
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} data-testid="phone-check-add">
          {t('add', { n: on.length })}
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={close}>
          {tc('close')}
        </button>
      )}
    </>
  ) : (
    <>
      <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>
        {tc('cancel')}
      </button>
      <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} data-testid="phone-check-submit">
        {busy ? t('checking') : t('check')}
      </button>
    </>
  );

  return (
    <Modal open={open} title={t('title')} onClose={close} onSubmit={() => void (rows ? add() : check())} foot={foot} busy={busy}>
      {rows ? (
        <div className="ui-fields" data-testid="phone-check-results">
          {on.length + off.length > 0 && <p role="status">{t('summary', { on: on.length, off: off.length })}</p>}
          {unknown.length > 0 && <p className="ui-help">{t('unknown', { n: unknown.length })}</p>}
          {invalid.length > 0 && <p className="ui-help gr-phone-check-invalid">{t('invalid', { list: invalid.join(', ') })}</p>}
          <ul className="gr-pick-list gr-phone-check-list" aria-label={t('results')}>
            {rows.map((r) => (
              <li key={r.phone} data-status={r.status} data-testid="phone-check-row">
                <span className="gr-mono">{formatWaPhone(r.phone)}</span>
                <span className={BADGE[r.status]}>{t(LABEL[r.status])}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <label className="ui-field">
          <span className="label">{t('phones')}</span>
          <textarea className="textarea" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'+54 9 11 5555 0000\n+52 55 5555 0000'} />
          <span className="ui-help">{t('phonesHelp', { max: PHONE_CHECK_MAX })}</span>
        </label>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
