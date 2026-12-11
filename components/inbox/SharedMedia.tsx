'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { SharedMessage } from '@/lib/inbox/team';
import { DocCard, ImageView, VideoView, VoicePlayer } from '@/components/groups/wa/MediaParts';
import { fileSize } from '@/components/groups/wa/format';
import { EMAIL_ATTACHMENT_MAX_BYTES } from '@/lib/inbox/attachments-shared';

const KINDS = ['image', 'video', 'audio', 'document', 'sticker'];

/**
 * Los archivos de un mensaje en Compartidos conmigo (components/inbox/InboxShared.tsx): la foto, el video, el audio o
 * el documento (con la vista previa del PDF) de un chat de WhatsApp, y el correo con su formato y sus adjuntos. Las
 * mismas piezas que ve la dueña (MediaParts). Cada archivo se pide a /api/inbox/media/<id>, que mira en cada pedido
 * que el hilo siga compartido (lib/inbox/team.ts mediaOwnerFor). Nada se guarda en el mensaje desde acá: la vista
 * previa de un PDF la guarda solo la dueña.
 */
export default function SharedMedia({ m, owner }: { m: SharedMessage; owner: string }) {
  const t = useTranslations('inbox.message');
  const ts = useTranslations('inbox.shared');
  const locale = useLocale();
  const [images, setImages] = useState(false);
  const src = `/api/inbox/media/${encodeURIComponent(m.id)}`;
  const label = t(`media.${KINDS.includes(m.mediaType) ? m.mediaType : 'document'}` as 'media.image');
  const meta = m.media ?? {};
  let file: ReactNode = null;
  if (m.hasMedia) {
    const kind = m.mediaType;
    if (kind === 'image' || kind === 'sticker') {
      file = <ImageView url={src} alt={m.mediaName || label} sticker={kind === 'sticker'} caption={Boolean(m.body)} thumbnail={meta.thumb} width={meta.width} height={meta.height} />;
    } else if (kind === 'video') {
      file = <VideoView url={src} seconds={meta.duration} thumbnail={meta.thumb} width={meta.width} height={meta.height} />;
    } else if (kind === 'audio') {
      // Quién la grabó: sus iniciales al lado, como en el chat de la dueña (sin esto quedaba un círculo vacío).
      const who = (m.fromMe ? owner : m.senderName) || label;
      file = <VoicePlayer id={m.id} src={src} seconds={meta.duration} voice={!!meta.ptt} name={meta.ptt ? undefined : m.mediaName || undefined} avatar={{ name: who, seed: who }} />;
    } else {
      file = <DocCard url={src} name={m.mediaName || label} type={meta.mime ?? ''} size={meta.size} pages={meta.pages} thumbnail={meta.thumb} verify />;
    }
  }
  if (!file && !m.hasHtml && !m.attachments.length) return null;
  return (
    <div className="ib-shared-media" data-testid="inbox-shared-media" data-kind={m.hasMedia ? m.mediaType : m.hasHtml ? 'html' : 'attachments'}>
      {file}
      {m.hasHtml && (
        <div className="ib-mail-html">
          <iframe
            // Sin scripts, sin formularios y sin nuestro origen, como en el hilo de la dueña (Conversation.tsx).
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            src={`${src}?html=1${images ? '&images=1' : ''}`}
            title={t('htmlTitle', { from: m.senderName || '' })}
            data-testid="inbox-shared-html"
          />
          {!images && (
            <div className="ib-row ib-mail-html-bar">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImages(true)}>
                {t('loadImages')}
              </button>
            </div>
          )}
        </div>
      )}
      {m.attachments.length > 0 && (
        <ul className="ib-mail-atts" aria-label={t('attachments')} data-testid="inbox-shared-attachments">
          {m.attachments.map((a, i) => {
            const size = fileSize(a.size, locale);
            // Uno grande no se baja por zerosoft y se abre en la cuenta de correo de la dueña: acá solo el nombre.
            const big = a.size > EMAIL_ATTACHMENT_MAX_BYTES;
            const inner = (
              <>
                <span className="ib-mail-att-icon" aria-hidden="true">
                  {attachmentLabel(a.name, a.type)}
                </span>
                <span className="ib-mail-att-name" title={a.name}>
                  {a.name}
                </span>
                <span className="ib-dim ib-mail-att-size">{big ? ts('attachmentTooBig', { size, name: owner }) : size}</span>
              </>
            );
            return (
              <li key={`${i}-${a.name}`}>
                {big ? (
                  <span className="ib-mail-att is-off">{inner}</span>
                ) : (
                  <a className="ib-mail-att" href={`${src}?att=${i}`} download={a.name} aria-label={t('attachmentDownload', { name: a.name, size })} data-testid="inbox-shared-attachment">
                    {inner}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Lo que dice el ícono de un adjunto: la extensión (PDF, ZIP), o el tipo si no tiene (como Conversation.tsx). */
function attachmentLabel(name: string, type: string): string {
  const sub = type.split('/')[1]?.split(/[+.;-]/)[0] ?? '';
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? (sub && sub !== 'vnd' && sub.length <= 4 ? sub : '');
  return ext.slice(0, 4).toUpperCase() || '·';
}
