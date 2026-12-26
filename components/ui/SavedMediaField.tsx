'use client';

import { useId, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { fileSize } from '@/components/groups/wa/format';
import { SAVED_MEDIA_MAX } from '@/lib/saved-reply-media-client';
import '@/styles/saved-media.css';

export interface SavedMediaValue {
  /** El archivo que ya tiene guardado la respuesta (null: ninguno, o se sacó). */
  current: { name: string; size: number } | null;
  /** Uno elegido ahora, que reemplaza al guardado al guardar. */
  picked: File | null;
}

/**
 * El archivo de una respuesta guardada en su editor (respuestas rápidas de Lines, snippets de Inbox): un botón para
 * elegir una foto, un video o un documento y, ya elegido, su nombre y tamaño con Cambiar y Quitar. Lo de más de 4 MB
 * no entra (avisa con `onError`).
 */
export default function SavedMediaField({
  value,
  onChange,
  onError,
  testId = 'saved-media',
  accept,
  addLabel,
  help,
}: {
  value: SavedMediaValue;
  onChange: (next: SavedMediaValue) => void;
  onError: (message: string) => void;
  testId?: string;
  /** Qué archivos ofrece el selector (el catálogo: solo fotos). */
  accept?: string;
  /** El botón y la ayuda, si no son los de una respuesta guardada. */
  addLabel?: string;
  help?: string;
}) {
  const t = useTranslations('common.savedMedia');
  const locale = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const shown = value.picked ? { name: value.picked.name || 'file', size: value.picked.size } : value.current;

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (file.size > SAVED_MEDIA_MAX) return onError(t('tooLarge'));
    if (file.size === 0) return;
    onChange({ ...value, picked: file });
  };

  return (
    <div className="saved-media" data-testid={testId}>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-hidden="true"
        tabIndex={-1}
        data-testid={`${testId}-input`}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {shown ? (
        <div className="saved-media-row" data-testid={`${testId}-file`}>
          <svg className="saved-media-clip" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.5 4.5 5.8 9.2a1.4 1.4 0 0 0 2 2l5-5a2.8 2.8 0 0 0-4-4l-5 5a4.2 4.2 0 0 0 6 6l4.2-4.2" />
          </svg>
          <span className="saved-media-name" title={shown.name}>
            {shown.name}
          </span>
          {shown.size > 0 && <span className="saved-media-size">{fileSize(shown.size, locale)}</span>}
          <span className="saved-media-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => input.current?.click()} data-testid={`${testId}-change`}>
              {t('change')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ current: null, picked: null })} data-testid={`${testId}-remove`}>
              {t('remove')}
            </button>
          </span>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary btn-sm saved-media-add" onClick={() => input.current?.click()} aria-describedby={helpId} data-testid={`${testId}-add`}>
          {addLabel ?? t('attach')}
        </button>
      )}
      <span className="ui-help" id={helpId}>
        {help ?? t('help')}
      </span>
    </div>
  );
}

/** En la lista de respuestas: el clip y el nombre del archivo que sale con el texto. */
export function SavedMediaTag({ name, testId = 'saved-media-tag' }: { name: string; testId?: string }) {
  const t = useTranslations('common.savedMedia');
  return (
    <span className="saved-media-tag" data-testid={testId} title={name}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.5 4.5 5.8 9.2a1.4 1.4 0 0 0 2 2l5-5a2.8 2.8 0 0 0-4-4l-5 5a4.2 4.2 0 0 0 6 6l4.2-4.2" />
      </svg>
      <span className="sr-only">{t('withFile', { name })}</span>
      <span aria-hidden="true">{name}</span>
    </span>
  );
}

/** Lo que se manda al guardar: el archivo nuevo, o sacar el que había. */
export function appendSavedMedia(form: FormData, value: SavedMediaValue, had: boolean): void {
  if (value.picked) form.append('file', value.picked, value.picked.name || 'file');
  else if (had && !value.current) form.append('removeMedia', '1');
}
