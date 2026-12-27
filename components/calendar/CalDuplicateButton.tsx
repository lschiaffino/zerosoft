'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import CalIcon from './cal-icons';

interface CalDuplicateButtonProps {
  eventTypeId: string;
  title: string;
  /** Solo el ícono (fila de la lista) o ícono y texto (cabecera del editor). */
  compact?: boolean;
  /** Hay cambios sin guardar: la copia sale de lo guardado, así que se pide guardar antes. */
  disabledReason?: string | null;
  onError?: (message: string) => void;
}

/**
 * Duplica un tipo de evento (reglas, preguntas, horario, hosts y workflows)
 * y abre la copia en el editor para cambiarle el nombre y la duración.
 */
export default function CalDuplicateButton({ eventTypeId, title, compact, disabledReason, onError }: CalDuplicateButtonProps) {
  const t = useTranslations('calendar');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    if (busy || disabledReason) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/calendar/event-types/${eventTypeId}/duplicate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: t('list.copyTitle', { title }).slice(0, 200) }),
    }).catch(() => null);
    if (res && res.status === 201) {
      const copy = (await res.json()) as { id: string };
      router.push(`/app/calendar/event-types/${copy.id}`);
      router.refresh();
      return;
    }
    setBusy(false);
    const message = t('errors.generic');
    if (onError) onError(message);
    else setError(message);
  }

  const label = compact ? `${t('list.duplicate')}: ${title}` : undefined;
  return (
    <>
      <button
        type="button"
        className={compact ? 'btn btn-ghost btn-icon btn-sm' : 'btn btn-sm'}
        onClick={onClick}
        aria-busy={busy || undefined}
        aria-disabled={disabledReason ? true : undefined}
        title={disabledReason ?? t('list.duplicate')}
        aria-label={label}
        data-testid="cal-duplicate"
      >
        <CalIcon name="duplicate" />
        {!compact && t('list.duplicate')}
      </button>
      {error && (
        <p className="ui-error cal-delete-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
