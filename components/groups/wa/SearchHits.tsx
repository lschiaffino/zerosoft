'use client';

import { highlightParts, type SearchHit } from '@/lib/lines-search-hits';
import { listTime } from './format';
import { plainWa } from './rich';

/**
 * Lines: los otros mensajes de un chat que coinciden con la búsqueda de la bandeja, debajo de la fila del chat (que
 * ya muestra el más nuevo). Antes la búsqueda dejaba ver un solo mensaje por chat. Cada fila trae la fecha y el
 * texto con lo encontrado marcado; elegirla abre el chat en ese mensaje, como en WhatsApp Web.
 */
export default function SearchHits({
  hits,
  q,
  locale,
  you,
  note,
  onPick,
}: {
  hits: readonly SearchHit[];
  q: string;
  locale: string;
  /** "Vos" / "You": delante de lo que mandó la línea. */
  you: string;
  /** "Nota": delante de una nota interna. */
  note: string;
  onPick: (hit: SearchHit) => void;
}) {
  return (
    <>
      {hits.map((h) => {
        const who = h.note ? note : h.out ? you : h.sender;
        return (
          <li key={h.id} className="gr-hit-item">
            <button type="button" className="gr-hit" data-testid="lines-search-hit" data-message={h.id} onClick={() => onPick(h)}>
              <span className="gr-hit-text">
                {who && <span className="gr-hit-who">{who}: </span>}
                {highlightParts(plainWa(h.text), q).map((p, i) => (p.hit ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
              </span>
              <span className="gr-hit-time">{listTime(h.at, locale)}</span>
            </button>
          </li>
        );
      })}
    </>
  );
}
