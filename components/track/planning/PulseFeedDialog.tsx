'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from './shared';

export interface PulseFeedValue {
  name: string;
  teams: string[];
  plans: string[];
  initiatives: string[];
}

export interface PulseFeedChoices {
  teams: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string }>;
  initiatives: Array<{ id: string; name: string }>;
}

type Group = 'teams' | 'plans' | 'initiatives';
const GROUPS: Group[] = ['teams', 'plans', 'initiatives'];

/**
 * Crear o editar un feed propio de Track › Updates: un nombre y los equipos, projects e iniciativas que trae (al menos
 * uno). Esc, clic afuera o Cancelar cierran; Enter en el nombre guarda. Las listas largas se filtran con un campo.
 */
export default function PulseFeedDialog({
  open,
  initial,
  choices,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: PulseFeedValue | null;
  choices: PulseFeedChoices | null;
  onClose: () => void;
  /** Devuelve un error para mostrar, o nada si guardó. */
  onSave: (value: PulseFeedValue) => Promise<string | void>;
}) {
  const t = useTranslations('trackPlanning.pulse.feeds');
  const id = useId();
  const [value, setValue] = useState<PulseFeedValue>(initial ?? { name: '', teams: [], plans: [], initiatives: [] });
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValue(initial ?? { name: '', teams: [], plans: [], initiatives: [] });
    setQuery('');
    setError('');
    setBusy(false);
  }, [open, initial]);

  const q = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => {
    const out = {} as Record<Group, Array<{ id: string; name: string }>>;
    for (const g of GROUPS) out[g] = (choices?.[g] ?? []).filter((o) => !q || o.name.toLocaleLowerCase().includes(q));
    return out;
  }, [choices, q]);
  const picked = value.teams.length + value.plans.length + value.initiatives.length;
  const canSave = Boolean(value.name.trim()) && picked > 0 && !busy;

  const toggle = (g: Group, itemId: string, on: boolean) =>
    setValue((v) => ({ ...v, [g]: on ? [...v[g].filter((x) => x !== itemId), itemId] : v[g].filter((x) => x !== itemId) }));

  const submit = async () => {
    if (!canSave) return;
    setBusy(true);
    setError('');
    const err = await onSave({ ...value, name: value.name.trim() });
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <Modal
      open={open}
      title={initial ? t('editTitle') : t('newTitle')}
      onClose={onClose}
      testId="tp-pulse-feed-dialog"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={!canSave} aria-busy={busy || undefined} data-testid="tp-pulse-feed-save">
            {t('save')}
          </button>
        </>
      }
    >
      <form
        className="tp-pulse-feed-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="ui-field">
          <label className="label" htmlFor={`${id}-name`}>
            {t('name')}
          </label>
          <input
            id={`${id}-name`}
            className="input"
            value={value.name}
            maxLength={60}
            onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))}
            placeholder={t('namePlaceholder')}
            autoFocus
            data-autofocus
            data-testid="tp-pulse-feed-name"
          />
        </div>
        <p className="ui-help">{t('sourcesHelp')}</p>
        <div className="ui-field">
          <label className="sr-only" htmlFor={`${id}-filter`}>
            {t('filter')}
          </label>
          <input
            id={`${id}-filter`}
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Enter en el filtro no guarda: solo filtra.
              if (e.key === 'Enter') e.preventDefault();
            }}
            placeholder={t('filter')}
            data-testid="tp-pulse-feed-filter"
          />
        </div>
        {choices === null ? (
          <p className="ui-help" aria-busy="true">
            {t('loading')}
          </p>
        ) : (
          GROUPS.map((g) => (
            <fieldset key={g} className="tp-pulse-feed-group" data-testid={`tp-pulse-feed-group-${g}`}>
              <legend className="label">
                {t(`groups.${g}`)}
                {value[g].length > 0 && <span className="ui-help"> · {value[g].length}</span>}
              </legend>
              {visible[g].length === 0 ? (
                <p className="ui-help">{choices[g].length ? t('noMatch') : t(`none.${g}`)}</p>
              ) : (
                <ul className="tp-pulse-feed-options">
                  {visible[g].map((o) => (
                    <li key={o.id}>
                      <label className="ui-check">
                        <input
                          type="checkbox"
                          checked={value[g].includes(o.id)}
                          onChange={(e) => toggle(g, o.id, e.target.checked)}
                          data-testid="tp-pulse-feed-option"
                          data-group={g}
                          data-id={o.id}
                        />
                        <span className="tp-pulse-feed-option-name">{o.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          ))
        )}
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
        {/* Enter en el nombre envía el formulario. */}
        <button type="submit" hidden tabIndex={-1} aria-hidden />
      </form>
    </Modal>
  );
}
