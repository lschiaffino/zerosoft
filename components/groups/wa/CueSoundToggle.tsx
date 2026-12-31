'use client';

import { playMessageCue, useCueSound } from './useMessageCue';

/**
 * El interruptor del sonido de mensaje nuevo (Lines › Ajustes › Apps y avisos, Inbox › Ajustes › Notificaciones).
 * Es de este navegador, como en WhatsApp Web. Al prenderlo suena una vez, para saber cómo es.
 */
export default function CueSoundToggle({ label, help, variant }: { label: string; help: string; variant: 'lines' | 'inbox' }) {
  const [on, setOn] = useCueSound();
  const input = (
    <input
      type="checkbox"
      role="switch"
      checked={on}
      data-testid="wa-cue-sound"
      onChange={(e) => {
        setOn(e.target.checked);
        if (e.target.checked) playMessageCue();
      }}
    />
  );
  // Cada app arma sus interruptores a su manera (styles/inbox.css y los de Lines): acá se sigue la de cada una.
  if (variant === 'inbox') {
    return (
      <>
        <label className="ib-row">
          <span className="ui-switch">{input}</span>
          <span>{label}</span>
        </label>
        <p className="ib-help">{help}</p>
      </>
    );
  }
  return (
    <>
      <label className="ui-switch">
        {input}
        {label}
      </label>
      <p className="ui-help">{help}</p>
    </>
  );
}
