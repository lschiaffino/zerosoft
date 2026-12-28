'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AUTO_REPLY_KINDS, AUTO_TEXT_MAX, type AutoReplyKind } from '@/lib/track-email-auto';
import type { IntakeAddressDto } from '@/lib/track-email-intake';
import type { PatchResult } from './EmailIntakeCustom';
import { pushNotice } from './trackUndo';

type Defaults = Record<AutoReplyKind, string>;

/** Lo que se edita es el texto que sale: el propio o, si no hay, el de siempre. */
const draftsFor = (row: IntakeAddressDto, defaults: Defaults): Record<AutoReplyKind, string> => ({
  created: row.autoTexts.created ?? defaults.created,
  done: row.autoTexts.done ?? defaults.done,
  canceled: row.autoTexts.canceled ?? defaults.canceled,
});

/**
 * Respuestas automáticas de una dirección de entrada (como Linear Asks): al crear el issue, al completarlo y al
 * cancelarlo, cada una prendida o apagada y con texto propio opcional. Las cambian los dueños del team; los miembros
 * ven cuáles están prendidas.
 */
export default function EmailIntakeAuto({
  row,
  canManage,
  busy,
  onPatch,
}: {
  row: IntakeAddressDto;
  canManage: boolean;
  busy: boolean;
  onPatch: (body: Record<string, unknown>) => Promise<PatchResult>;
}) {
  const t = useTranslations('track.emailIntake.auto');
  const tr = useTranslations('track.emailIntake.reply.auto');
  const id = useId();
  const [open, setOpen] = useState(false);
  // Con {id} literal: es lo que se guarda y lo que el servidor cambia al mandar.
  const defaults: Defaults = { created: tr('created', { id: '{id}' }), done: tr('done', { id: '{id}' }), canceled: tr('canceled', { id: '{id}' }) };
  const [drafts, setDrafts] = useState(() => draftsFor(row, defaults));
  const [error, setError] = useState<string | null>(null);
  // El switch cambia al tocarlo; si el servidor no lo guarda, vuelve a como estaba.
  const [pending, setPending] = useState<Partial<Record<AutoReplyKind, boolean>>>({});

  useEffect(() => {
    if (!open) setDrafts(draftsFor(row, defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- defaults sale de las traducciones, no cambia entre renders.
  }, [row, open]);

  const toggle = async (kind: AutoReplyKind, on: boolean) => {
    setError(null);
    setPending((p) => ({ ...p, [kind]: on }));
    const r = await onPatch({ autoReplies: { [kind]: on } });
    setPending((p) => {
      const next = { ...p };
      delete next[kind];
      return next;
    });
    if (!r.ok) setError(t('error'));
  };

  const save = async () => {
    setError(null);
    // Igual al de siempre (o vacío): se guarda sin texto propio y sigue al de siempre.
    const own = (kind: AutoReplyKind) => (drafts[kind].trim() && drafts[kind].trim() !== defaults[kind] ? drafts[kind] : null);
    const r = await onPatch({ autoTexts: { created: own('created'), done: own('done'), canceled: own('canceled') } });
    if (!r.ok) return setError(t('error'));
    pushNotice(t('saved'));
    setOpen(false);
  };

  const legendId = `${id}-legend`;
  return (
    <div className="track-intake-auto" role="group" aria-labelledby={legendId} data-testid="track-email-intake-auto">
      <span className="track-intake-label" id={legendId}>
        {t('title')}
      </span>
      <div className="track-intake-auto-switches">
        {AUTO_REPLY_KINDS.map((kind) => (
          <label key={kind} className="ui-switch">
            <input
              type="checkbox"
              role="switch"
              checked={pending[kind] ?? row.autoReplies[kind]}
              disabled={!canManage || busy}
              onChange={(e) => void toggle(kind, e.target.checked)}
              data-testid={`track-email-intake-auto-${kind}`}
            />
            {t(kind)}
          </label>
        ))}
      </div>
      <p className="ui-help">{t('unverified')}</p>
      {error ? (
        <p className="ui-error" role="alert">
          {error}
        </p>
      ) : null}
      {canManage ? (
        <details
          className="track-intake-guide"
          open={open}
          onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
          data-testid="track-email-intake-auto-edit"
        >
          <summary>{t('edit')}</summary>
          <form
            className="track-intake-auto-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                // Cierra el editor sin guardar; sin preventDefault el <dialog> de los ajustes también se cerraría.
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
          >
            {AUTO_REPLY_KINDS.map((kind) => (
              <label key={kind} className="track-intake-auto-field">
                <span className="track-intake-label">{t('messageLabel', { kind: t(kind) })}</span>
                <textarea
                  className="input"
                  rows={3}
                  maxLength={AUTO_TEXT_MAX}
                  value={drafts[kind]}
                  disabled={busy}
                  onChange={(e) => setDrafts((d) => ({ ...d, [kind]: e.target.value }))}
                  data-testid={`track-email-intake-auto-text-${kind}`}
                />
              </label>
            ))}
            <p className="ui-help">{t('placeholderHelp', { id: '{id}', title: '{title}' })}</p>
            <div>
              <button type="submit" className="btn btn-sm" disabled={busy} data-testid="track-email-intake-auto-save">
                {t('save')}
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}
