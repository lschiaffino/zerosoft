'use client';

import { useEffect, useRef, useState } from 'react';
import RichText, { type MentionLabels } from './RichText';
import { READ_MORE_OPEN_EVENT, readMoreCut } from './read-more';

/**
 * El texto de un mensaje con "Leer más" si es muy largo (Lines e Inbox), como WhatsApp Web. Se abre con el botón
 * o cuando alguien salta a ese mensaje (evento READ_MORE_OPEN_EVENT sobre el .gr-msg).
 */
export default function LongText({ text, mentions, label }: { text: string; mentions?: MentionLabels; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const cut = open ? null : readMoreCut(text);
  const clipped = cut != null;

  useEffect(() => {
    if (!clipped) return;
    const msg = ref.current?.closest('.gr-msg');
    if (!msg) return;
    const onOpen = () => setOpen(true);
    msg.addEventListener(READ_MORE_OPEN_EVENT, onOpen);
    return () => msg.removeEventListener(READ_MORE_OPEN_EVENT, onOpen);
  }, [clipped]);

  if (cut == null) return <RichText text={text} mentions={mentions} />;
  return (
    <>
      <RichText text={`${text.slice(0, cut)}…`} mentions={mentions} />{' '}
      <button
        ref={ref}
        type="button"
        className="wa-read-more"
        data-testid="wa-read-more"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {label}
      </button>
    </>
  );
}

/** Abre el "Leer más" del mensaje `el` (un .gr-msg), si estaba cortado. */
export function openReadMore(el: Element | null) {
  el?.dispatchEvent(new Event(READ_MORE_OPEN_EVENT));
}
