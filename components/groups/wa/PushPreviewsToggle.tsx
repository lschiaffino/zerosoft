'use client';

import { usePushPreviews } from './push-previews';

/**
 * El interruptor "Mostrar vistas previas" de los avisos (Lines › Ajustes › Apps y avisos, Inbox › Ajustes ›
 * Notificaciones), como en WhatsApp Web. Es de este navegador. `hidden`: lo que dice el aviso en lugar del texto.
 */
export default function PushPreviewsToggle({ label, help, hidden, variant }: { label: string; help: string; hidden: string; variant: 'lines' | 'inbox' }) {
  const [on, setOn] = usePushPreviews(hidden);
  const input = <input type="checkbox" role="switch" checked={on} data-testid="wa-push-previews" onChange={(e) => setOn(e.target.checked)} />;
  // Cada app arma sus interruptores a su manera (styles/inbox.css y los de Lines), como CueSoundToggle.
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
