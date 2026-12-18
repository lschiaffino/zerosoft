'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import QRCode from 'qrcode';
import { CHAT_LINK_TEXT_MAX, chatLink, chatLinkDigits, chatLinkFileName } from '@/lib/wa-chat-link';
import { Modal, api, useErrorText } from './dialog-kit';

/** Una línea (o un número de WhatsApp de Inbox) con su teléfono. */
export interface ChatLinkLine {
  id: string;
  name: string;
  phone: string;
}

/** El mensaje escrito de antemano de cada línea queda en este dispositivo (como el link corto de WhatsApp Business). */
const draftKey = (id: string) => `zs.waChatLink.${id}`;

function readDraft(id: string): string {
  try {
    return window.localStorage.getItem(draftKey(id)) ?? '';
  } catch {
    return '';
  }
}

function saveDraft(id: string, text: string) {
  try {
    if (text.trim()) window.localStorage.setItem(draftKey(id), text);
    else window.localStorage.removeItem(draftKey(id));
  } catch {
    /* sin almacenamiento: el mensaje vale mientras el diálogo está abierto */
  }
}

/**
 * Link y código QR para chatear, como el link corto de WhatsApp Business: cada línea tiene su wa.me (con un mensaje que
 * ya aparece escrito, si se quiere), para copiarlo, abrirlo o bajar el QR. En Lines, en Ajustes › Respuestas rápidas,
 * junto a los mensajes automáticos (las líneas que la persona ve, app/api/groups/numbers). En Inbox (`lines`), los
 * números de WhatsApp de la persona, que ya trae la pantalla de Ajustes.
 */
export default function ChatLinkPanel({ lines: given }: { lines?: ChatLinkLine[] }) {
  const inbox = given !== undefined;
  const t = useTranslations('inboxWa.chatLink');
  const errText = useErrorText();
  const [fetched, setFetched] = useState<ChatLinkLine[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<ChatLinkLine | null>(null);
  const lines = given ?? fetched;

  async function load() {
    setError('');
    const res = await api<{ numbers: ChatLinkLine[] }>('/api/groups/numbers');
    if (!res.data) return setError(errText(res.error));
    setFetched(res.data.numbers.map((n) => ({ id: n.id, name: n.name, phone: n.phone })));
  }
  useEffect(() => {
    if (!inbox) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox]);

  const body = (
    <>
      {error ? (
        <p className="ui-error" role="alert">
          {error}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            {t('retry')}
          </button>
        </p>
      ) : lines === null ? (
        <p className="ui-help" aria-busy="true">
          {t('loading')}
        </p>
      ) : lines.length === 0 ? (
        <p className="ui-help" data-testid="chat-link-empty">
          {t(inbox ? 'noNumbers' : 'noLines')}
        </p>
      ) : (
        <ul className="gr-mini-list gr-auto-list">
          {lines.map((l) => {
            const digits = chatLinkDigits(l.phone);
            const name = l.name || t('unnamed');
            return (
              <li key={l.id} data-testid="chat-link-line" data-line={l.id}>
                <span className="gr-auto-line">
                  <strong className="gr-auto-name">{name}</strong>
                  {digits ? <span className="ui-help gr-mono">…{digits.slice(-4)}</span> : <span className="ui-help gr-auto-state">{t('noPhone')}</span>}
                </span>
                {digits && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(l)} data-testid="chat-link-open" aria-label={t('openFor', { line: name })}>
                    {t('open')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open && <ChatLinkDialog line={open} onClose={() => setOpen(null)} />}
    </>
  );

  if (inbox)
    return (
      <section className="ib-section" id="chat-link" aria-labelledby="ib-chat-link-h" data-testid="chat-link" data-setting="inbox-chat-link">
        <h2 className="ib-h2" id="ib-chat-link-h">
          {t('title')}
        </h2>
        <p className="ib-help">{t('introInbox')}</p>
        {body}
      </section>
    );
  return (
    <section className="ui-section" aria-labelledby="gr-chat-link-h" data-testid="chat-link" data-setting="lines-chat-link">
      <div className="ui-section-body">
        <div className="ui-section-head">
          <h2 className="ui-section-title" id="gr-chat-link-h">
            {t('title')}
          </h2>
        </div>
        <p className="ui-help">{t('intro')}</p>
        {body}
      </div>
    </section>
  );
}

function ChatLinkDialog({ line, onClose }: { line: ChatLinkLine; onClose: () => void }) {
  const t = useTranslations('inboxWa.chatLink');
  const uid = useId();
  const name = line.name || t('unnamed');
  const [text, setText] = useState(() => readDraft(line.id));
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState<'' | 'ok' | 'failed'>('');
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const link = chatLink(line.phone, text);

  useEffect(() => {
    saveDraft(line.id, text);
  }, [line.id, text]);

  // El QR siempre oscuro sobre blanco (en modo oscuro también): es lo que lee la cámara.
  useEffect(() => {
    let live = true;
    if (!link) return setQr('');
    QRCode.toDataURL(link, { margin: 2, width: 480, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((url) => live && setQr(url))
      .catch(() => live && setQr(''));
    return () => {
      live = false;
    };
  }, [link]);

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  async function copy() {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    try {
      await navigator.clipboard.writeText(link);
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
    copiedTimer.current = setTimeout(() => setCopied(''), 2000);
  }

  return (
    <Modal
      open
      title={t('dialogTitle', { line: name })}
      onClose={onClose}
      // Enter en el link (o el botón de cerrar) cierra; no hay nada que guardar.
      onSubmit={onClose}
      foot={
        <button type="submit" className="btn btn-primary" data-testid="chat-link-close">
          {t('close')}
        </button>
      }
    >
      <div className="ui-fields gr-chatlink">
        <label className="ui-field">
          <span className="label">{t('message')}</span>
          <textarea
            className="textarea"
            rows={3}
            value={text}
            maxLength={CHAT_LINK_TEXT_MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('messagePlaceholder')}
            aria-describedby={`${uid}-help`}
            data-testid="chat-link-text"
          />
          <span className="ui-help" id={`${uid}-help`}>
            {t('messageHelp')}
          </span>
        </label>
        <div className="ui-field">
          <label className="label" htmlFor={`${uid}-link`}>
            {t('link')}
          </label>
          <div className="gr-chatlink-row">
            <input id={`${uid}-link`} className="input gr-mono" readOnly value={link} onFocus={(e) => e.currentTarget.select()} data-testid="chat-link-url" />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()} data-testid="chat-link-copy" data-state={copied || undefined}>
              {copied === 'ok' ? t('copied') : t('copy')}
            </button>
          </div>
          <span className="ui-help" role="status" aria-live="polite">
            {copied === 'failed' ? t('copyFailed') : copied === 'ok' ? t('copiedHelp') : ''}
          </span>
        </div>
        <div className="gr-chatlink-qr">
          <div className="gr-chatlink-qrbox" data-testid="chat-link-qr" data-ready={qr ? 'true' : undefined}>
            {qr ? (
              // Un data: URL armado en el navegador: next/image no suma nada.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={t('qrAlt', { line: name })} width={200} height={200} />
            ) : (
              <span className="ui-help" aria-busy="true" />
            )}
          </div>
          <div className="gr-chatlink-actions">
            <a className="btn btn-secondary btn-sm" href={qr || undefined} download={chatLinkFileName(line.name, line.phone)} aria-disabled={!qr || undefined} data-testid="chat-link-download">
              {t('download')}
            </a>
            <a className="btn btn-ghost btn-sm" href={link} target="_blank" rel="noopener noreferrer" data-testid="chat-link-test">
              {t('test')}
            </a>
          </div>
        </div>
      </div>
    </Modal>
  );
}
