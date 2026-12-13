'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal, useErrorText } from '../dialog-kit';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { EVENT_LIMITS, type EventDraft } from '@/lib/wa-event';

interface Fields {
  name: string;
  description: string;
  startDate: string;
  startTime: string;
  withEnd: boolean;
  endDate: string;
  endTime: string;
  place: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Como el teléfono: empieza en la próxima hora en punto y, si se agrega el fin, una hora después. */
function fresh(now = new Date()): Fields {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60_000);
  return { name: '', description: '', startDate: dateOf(start), startTime: timeOf(start), withEnd: false, endDate: dateOf(end), endTime: timeOf(end), place: '' };
}

/** El evento guardado en el formulario, para "Editar evento" (en la zona de quien edita). */
function fieldsOf(d: EventDraft): Fields {
  const start = new Date(d.start);
  const end = d.end ? new Date(d.end) : new Date(start.getTime() + 60 * 60_000);
  return {
    name: d.name,
    description: d.description ?? '',
    startDate: dateOf(start),
    startTime: timeOf(start),
    withEnd: Boolean(d.end),
    endDate: dateOf(end),
    endTime: timeOf(end),
    place: d.place ?? '',
  };
}

/** Fecha y hora del formulario (en la zona de quien escribe) → ISO, o '' si no es válida. */
function isoOf(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return '';
  const d = new Date(`${date}T${time}`);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}

/**
 * "Evento" del menú +, en Lines y en Inbox, como el del teléfono: nombre, descripción, inicio, fin (opcional) y
 * lugar. Las horas son las de quien lo escribe; WhatsApp las muestra a cada uno en su zona. `onSend` lo manda y
 * devuelve '' si salió o el código de error (se muestra acá y el diálogo queda abierto).
 *
 * Con `initial` es "Editar evento" (un evento que mandó la línea o la cuenta): arranca con lo que tiene, Guardar
 * manda el evento nuevo entero y "Cancelar evento" (`onCancelEvent`, después de confirmar) lo cancela para todos.
 * `errorText`: el texto de un código de error, si quien llama tiene uno propio (Inbox habla de "este WhatsApp").
 */
export default function EventDialog({
  open,
  supported = true,
  initial,
  onClose,
  onSend,
  onCancelEvent,
  errorText,
}: {
  open: boolean;
  supported?: boolean;
  initial?: EventDraft | null;
  onClose: () => void;
  onSend: (event: EventDraft) => Promise<string>;
  onCancelEvent?: () => Promise<string>;
  errorText?: (code: string) => string | null;
}) {
  const t = useTranslations('groups.events');
  const tc = useTranslations('groups.common');
  const groupsErr = useErrorText();
  const errText = (code: string) => errorText?.(code) || groupsErr(code);
  const editing = Boolean(initial);
  const [f, setF] = useState<Fields>(() => (initial ? fieldsOf(initial) : fresh()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const set = (patch: Partial<Fields>) => setF((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    if (open) {
      setError('');
      setConfirmCancel(false);
      if (initial) setF(fieldsOf(initial));
      else setF((prev) => (prev.name || prev.description || prev.place ? prev : fresh()));
    }
    // Solo al abrir: lo que se escribe no se pisa si el evento llega actualizado mientras tanto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function cancelEvent() {
    if (!onCancelEvent) return;
    setConfirmCancel(false);
    setBusy(true);
    setError('');
    const err = await onCancelEvent();
    setBusy(false);
    if (err) setError(errText(err));
  }

  async function send() {
    const name = f.name.trim();
    if (!name) return setError(errText('event_name'));
    const start = isoOf(f.startDate, f.startTime);
    if (!start) return setError(errText('event_start'));
    const end = f.withEnd ? isoOf(f.endDate, f.endTime) : '';
    if (f.withEnd && (!end || end <= start)) return setError(errText('event_end'));
    setBusy(true);
    setError('');
    const err = await onSend({
      name,
      start,
      ...(end ? { end } : {}),
      ...(f.description.trim() ? { description: f.description.trim() } : {}),
      ...(f.place.trim() ? { place: f.place.trim() } : {}),
    });
    setBusy(false);
    if (err) return setError(errText(err));
    if (!editing) setF(fresh());
  }

  return (
    <>
      <Modal
        open={open}
        title={editing ? t('editTitle') : t('title')}
        onClose={onClose}
        onSubmit={() => void send()}
        busy={busy}
        foot={
          <>
            {editing && onCancelEvent && (
              <button type="button" className="btn btn-ghost btn-danger gr-event-cancel" onClick={() => setConfirmCancel(true)} disabled={busy || !supported} data-testid="event-cancel">
                {t('cancelEvent')}
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {tc('cancel')}
            </button>
            <button type="submit" className="btn btn-primary" aria-busy={busy || undefined} disabled={!supported} data-testid="event-send">
              {editing ? t('save') : t('send')}
            </button>
          </>
        }
      >
        <div className="ui-fields gr-event-fields" data-testid="event-dialog">
          {!supported && (
            <p className="gr-banner is-bad" role="alert">
              {t('unsupported')}
            </p>
          )}
          <label className="ui-field">
            <span className="label">{t('name')}</span>
            <input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={EVENT_LIMITS.name} placeholder={t('namePlaceholder')} data-testid="event-name" autoFocus />
          </label>
          <label className="ui-field">
            <span className="label">{t('description')}</span>
            <textarea className="input" rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} maxLength={EVENT_LIMITS.description} data-testid="event-description" />
          </label>
          <fieldset className="ui-field">
            <legend className="label">{t('start')}</legend>
            <div className="gr-event-when">
              <input className="input" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} aria-label={t('startDate')} data-testid="event-start-date" required />
              <input className="input" type="time" value={f.startTime} onChange={(e) => set({ startTime: e.target.value })} aria-label={t('startTime')} data-testid="event-start-time" required />
            </div>
          </fieldset>
          <label className="gr-check-label">
            <input type="checkbox" className="ui-check" checked={f.withEnd} onChange={(e) => set({ withEnd: e.target.checked })} data-testid="event-with-end" />
            {t('withEnd')}
          </label>
          {f.withEnd && (
            <fieldset className="ui-field">
              <legend className="label">{t('end')}</legend>
              <div className="gr-event-when">
                <input className="input" type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} aria-label={t('endDate')} data-testid="event-end-date" />
                <input className="input" type="time" value={f.endTime} onChange={(e) => set({ endTime: e.target.value })} aria-label={t('endTime')} data-testid="event-end-time" />
              </div>
            </fieldset>
          )}
          <label className="ui-field">
            <span className="label">{t('place')}</span>
            <input className="input" value={f.place} onChange={(e) => set({ place: e.target.value })} maxLength={EVENT_LIMITS.place} placeholder={t('placePlaceholder')} data-testid="event-place" />
          </label>
          <p className="ui-help">{editing ? t('editHint') : t('hint')}</p>
          {error && (
            <p className="ui-error" role="alert" data-testid="event-error">
              {error}
            </p>
          )}
        </div>
      </Modal>
      {editing && onCancelEvent && (
        <ConfirmDialog
          open={open && confirmCancel}
          title={t('cancelEvent')}
          body={t('cancelConfirm')}
          confirmLabel={t('cancelEvent')}
          cancelLabel={t('keepEvent')}
          danger
          busy={busy}
          onConfirm={() => void cancelEvent()}
          onCancel={() => setConfirmCancel(false)}
        />
      )}
    </>
  );
}
