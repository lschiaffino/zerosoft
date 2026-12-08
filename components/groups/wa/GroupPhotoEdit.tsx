'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { MessageMenu, type MenuItem } from './Menu';
import { CameraIcon, PhotoIcon, Trash } from './icons';

/**
 * La foto del grupo en la info, como WhatsApp Web, para Lines e Inbox: al pasar el mouse dice "Cambiar la foto del
 * grupo" y un clic abre Ver la foto, Subir una foto y (si el servidor de WhatsApp puede) Sacar la foto. Cada app
 * sube y guarda a su manera (`onUpload`, `onRemove`). Sin permiso para cambiarla, quien la usa muestra solo la foto.
 */
export default function GroupPhotoEdit({
  name,
  hasPhoto,
  canRemove,
  children,
  onView,
  onUpload,
  onRemove,
  onInvalid,
}: {
  name: string;
  hasPhoto: boolean;
  canRemove: boolean;
  /** La foto (Avatar) que se muestra. */
  children: ReactNode;
  onView: () => void;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
  /** El archivo elegido no es una imagen que WhatsApp acepte. */
  onInvalid: () => void;
}) {
  const t = useTranslations('inboxWa.groupSettings');
  const w = useTranslations('inboxWa');
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  const items: MenuItem[] = [
    ...(hasPhoto ? [{ key: 'view', label: w('viewPhoto'), glyph: <PhotoIcon size={18} />, onSelect: onView }] : []),
    { key: 'upload', label: t('uploadPhoto'), glyph: <CameraIcon size={18} />, onSelect: () => file.current?.click() },
    ...(hasPhoto && canRemove ? [{ key: 'remove', label: t('removePhoto'), glyph: <Trash size={18} />, danger: true, onSelect: () => void run(onRemove) }] : []),
  ];

  return (
    <div className="ib-wa-photo-edit" aria-busy={busy || undefined} data-testid="group-photo">
      <MessageMenu
        label={`${t('changePhoto')}: ${name}`}
        items={items}
        className="ib-wa-hero-photo is-editable"
        align="left"
        trigger={
          <>
            {children}
            {/* Siempre en el DOM (se ve con hover o foco): el tamaño de la foto no cambia al pasar el mouse. */}
            <span className="ib-wa-photo-overlay" aria-hidden="true">
              <CameraIcon size={24} />
              <span>{t('changePhoto')}</span>
            </span>
          </>
        }
      />
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        data-testid="group-photo-input"
        aria-label={t('uploadPhoto')}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return onInvalid();
          void run(() => onUpload(f));
        }}
      />
    </div>
  );
}
