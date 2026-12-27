'use client';

import { useTranslations } from 'next-intl';

/** Evento que abre el modal de la lista de initiatives. */
export const NEW_INITIATIVE_EVENT = 'zs:track-new-initiative';

/** "Nueva initiative" de la cabecera, como "Nuevo project" en Projects: abre el modal de la lista. */
export default function NewInitiativeButton() {
  const t = useTranslations('trackPlanning');
  return (
    <button type="button" className="btn btn-primary" onClick={() => window.dispatchEvent(new Event(NEW_INITIATIVE_EVENT))} data-testid="tp-new-initiative">
      {t('initiatives.new')}
    </button>
  );
}
