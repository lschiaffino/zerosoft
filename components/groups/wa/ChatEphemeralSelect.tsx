'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { EPHEMERAL_CHOICES, nearestEphemeral } from '@/lib/wa-ephemeral-core';
import { ClockIcon } from './icons';

const KEY: Record<number, 'off' | 'day' | 'week' | 'quarter'> = { 0: 'off', 86_400: 'day', 604_800: 'week', 7_776_000: 'quarter' };

/**
 * "Mensajes temporales" de un chat 1:1, como en la info del contacto de WhatsApp: en Lines
 * (components/groups/ChatDetails.tsx) y en Inbox (components/inbox/wa/ContactPanel.tsx). Un select nativo, como el
 * tono del chat (ChatToneSelect): cambia en el momento y, si WhatsApp no lo acepta, vuelve a lo de antes. Sin
 * soporte del servidor de la línea se ve deshabilitado, con el motivo.
 */
export default function ChatEphemeralSelect({
  value,
  supported,
  disabled,
  variant,
  onSave,
}: {
  /** Segundos (0: apagados). */
  value: number;
  supported: boolean;
  disabled?: boolean;
  variant: 'lines' | 'inbox';
  /** Manda el cambio; true si WhatsApp lo tomó. */
  onSave: (seconds: number) => Promise<boolean>;
}) {
  const t = useTranslations('groups.wa.ephemeral');
  const id = useId();
  const helpId = `${id}-help`;
  const [shown, setShown] = useState(nearestEphemeral(value));
  const [busy, setBusy] = useState(false);
  // Llegó lo del servidor (un aviso del teléfono, otro chat): manda eso.
  useEffect(() => setShown(nearestEphemeral(value)), [value]);
  const help = !supported ? t('unsupported') : shown ? t('helpOn', { span: t(KEY[shown] ?? 'day') }) : t('helpOff');

  const select = (
    <select
      id={id}
      className={variant === 'inbox' ? 'select ib-wa-ephemeral' : 'select'}
      data-testid="chat-ephemeral-select"
      value={shown}
      aria-describedby={helpId}
      disabled={!supported || disabled || busy}
      onChange={async (e) => {
        const next = Number(e.target.value);
        const before = shown;
        setShown(next);
        setBusy(true);
        const ok = await onSave(next).catch(() => false);
        setBusy(false);
        if (!ok) setShown(before);
      }}
    >
      {EPHEMERAL_CHOICES.map((s) => (
        <option key={s} value={s}>
          {t(KEY[s])}
        </option>
      ))}
    </select>
  );
  if (variant === 'inbox') {
    return (
      <label className={`ib-wa-row ib-wa-action ib-wa-keep ib-wa-eph${supported ? '' : ' is-off'}`} data-testid="chat-ephemeral" aria-busy={busy || undefined}>
        <ClockIcon size={20} />
        <span className="ib-wa-row-main">
          <span className="ib-wa-row-name is-wrap">{t('label')}</span>
          <span className="ib-wa-muted" id={helpId}>
            {help}
          </span>
        </span>
        {select}
      </label>
    );
  }
  return (
    <section className="gr-detail-section" data-testid="chat-ephemeral" aria-busy={busy || undefined}>
      <label className="gr-detail-title" htmlFor={id}>
        {t('label')}
      </label>
      {select}
      <p className="ui-help" id={helpId}>
        {help}
      </p>
    </section>
  );
}
