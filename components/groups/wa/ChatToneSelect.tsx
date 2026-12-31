'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { CHAT_TONES, isChatTone } from '@/lib/wa-message-cue';
import { playMessageCue, useChatTone } from './useMessageCue';
import { MusicIcon } from './icons';

/**
 * El tono de notificación de un chat, como "Notificaciones personalizadas" de WhatsApp: en la info del chat de Lines
 * (components/groups/ChatDetails.tsx) y de Inbox (components/inbox/wa/ContactPanel.tsx). Un select nativo (teclado,
 * lector de pantalla y la hoja del teléfono sin trabajo extra); al elegir uno suena una vez para saber cómo es.
 * "Ninguno" no suena pero no silencia: sigue contando no leídos. Es de este navegador, como el sonido general.
 * Cada app lo arma como sus otras filas: Lines como una sección de los detalles, Inbox como la fila de mensajes
 * temporales (components/inbox/wa/GroupSettings.tsx).
 */
export default function ChatToneSelect({ chatId, muted, variant }: { chatId: string; muted: boolean; variant: 'lines' | 'inbox' }) {
  const t = useTranslations('groups.wa.tone');
  const [tone, setTone] = useChatTone(chatId);
  const id = useId();
  const helpId = `${id}-help`;
  const help = muted ? t('mutedHelp') : t('help');
  const select = (
    <select
      id={id}
      className={variant === 'inbox' ? 'select ib-wa-ephemeral' : 'select'}
      data-testid="chat-tone-select"
      value={tone}
      aria-describedby={helpId}
      onChange={(e) => {
        const next = e.target.value;
        if (!isChatTone(next)) return;
        setTone(next);
        if (next !== 'none') playMessageCue(Date.now(), next, true);
      }}
    >
      {CHAT_TONES.map((v) => (
        <option key={v} value={v}>
          {t(`tones.${v}`)}
        </option>
      ))}
    </select>
  );
  if (variant === 'inbox') {
    return (
      <label className="ib-wa-row ib-wa-action ib-wa-keep ib-wa-tone" data-testid="chat-tone">
        <MusicIcon size={20} />
        <span className="ib-wa-row-main">
          <span className="ib-wa-row-name is-wrap">{t('label')}</span>
          <span className="ib-wa-muted" id={helpId}>
            {help}
          </span>
        </span>
        {select}
      </label>
    );
  }
  return (
    <section className="gr-detail-section" data-testid="chat-tone">
      <label className="gr-detail-title" htmlFor={id}>
        {t('label')}
      </label>
      {select}
      <p className="ui-help" id={helpId}>
        {help}
      </p>
    </section>
  );
}
