'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import TrackIcon from '@/components/track/TrackIcon';
import { TRACK_VIEWS_CHANGED } from '@/components/track/trackEvents';
import { pushNotice } from '@/components/track/trackUndo';
import type { FavoriteKind } from '@/lib/track-entity-favorites';
import { api } from './shared';

/**
 * Estrella de un project, initiative, cycle, label o documento (como Linear):
 * lo suma a Favoritos en el sidebar. Arranca apagada hasta saber; si guardar
 * falla, vuelve atrás. Un clic antes de que llegue el estado inicial manda
 * sobre esa respuesta. Una lista con muchas estrellas (los documentos) pide
 * los favoritos una vez y pasa `initial` a cada una, que entonces no pide nada
 * (null mientras la lista todavía no sabe: la estrella espera, deshabilitada).
 */
export default function FavoriteStar({ kind, id, initial, name }: { kind: FavoriteKind; id: string; initial?: boolean | null; name?: string }) {
  const tx = useTranslations('track.ux');
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    if (initial !== undefined) {
      if (initial !== null && !touched.current) setOn(initial);
      return;
    }
    let alive = true;
    void api<{ rows: Array<{ kind: string; id: string }> }>('/api/track/favorites').then((r) => {
      if (alive && r.ok && !touched.current) setOn(r.data.rows.some((f) => f.kind === kind && f.id === id));
    });
    return () => {
      alive = false;
    };
  }, [kind, id, initial]);

  const toggle = async () => {
    if (busy || initial === null) return;
    touched.current = true;
    const next = !on;
    setOn(next);
    setBusy(true);
    const res = await api<{ favorite: boolean }>('/api/track/favorites', 'PUT', { kind, id, favorite: next });
    setBusy(false);
    if (!res.ok) {
      setOn(!next);
      pushNotice(tx('fav.error'));
      return;
    }
    setOn(res.data.favorite);
    window.dispatchEvent(new Event(TRACK_VIEWS_CHANGED));
    pushNotice(res.data.favorite ? tx('fav.added') : tx('fav.removed'));
  };

  const label = on ? tx('fav.remove') : tx('fav.add');
  // En una lista cada estrella dice de qué fila es ("Agregar a favoritos: Spec").
  const full = name ? `${label}: ${name}` : label;
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-icon track-head-icon tp-fav${on ? ' is-on' : ''}`}
      onClick={() => void toggle()}
      disabled={initial === null}
      aria-busy={initial === null || undefined}
      aria-pressed={on}
      aria-label={full}
      title={label}
      data-testid={`tp-${kind}-favorite`}
    >
      <TrackIcon name="star" size={14} />
    </button>
  );
}
