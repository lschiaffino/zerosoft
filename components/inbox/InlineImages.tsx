'use client';

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { inlineImagesIn } from '@/lib/inbox/email-format';
import { INLINE_IMAGE_TYPES, INLINE_IMAGE_UPLOAD_MAX, inlineImageMarker } from './email-format-ui';
import { uploadInboxFile } from './ScheduleDialog';

/**
 * Imágenes dentro de un correo (el campo de respuesta y "Mensaje nuevo"): pegar o arrastrar una imagen en el texto la
 * sube (como un adjunto) y deja en el cursor la marca ![nombre](/api/files/…), que sale como imagen del correo
 * (lib/inbox/email-format.ts). Solo PNG, JPEG, GIF y WebP de hasta 3 MB; lo demás que se arrastre sigue como siempre.
 * La marca entra como si se hubiera escrito (⌘Z la deshace).
 */
export function useInlineImages(target: RefObject<HTMLTextAreaElement | null>, setText: (v: string) => void, onError: (code: string) => void) {
  const [uploading, setUploading] = useState(0);
  // Al desmontar: una subida que termina después no escribe en un campo que ya no está.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const insert = (marker: string) => {
    const el = target.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    // En su propio renglón: la imagen no queda pegada a una palabra.
    const before = el.value.slice(0, start);
    const pre = before && !before.endsWith('\n') ? '\n' : '';
    const post = el.value.slice(end).startsWith('\n') ? '' : '\n';
    const piece = `${pre}${marker}${post}`;
    el.focus();
    el.setSelectionRange(start, end);
    const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, piece);
    if (!ok || !el.value.includes(marker)) setText(`${before}${piece}${el.value.slice(end)}`);
  };

  const add = (files: File[]): boolean => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) return false;
    for (const file of images) {
      if (!INLINE_IMAGE_TYPES.includes(file.type) || file.size > INLINE_IMAGE_UPLOAD_MAX) {
        onError('inline_image_invalid');
        continue;
      }
      setUploading((n) => n + 1);
      uploadInboxFile(file)
        .then((up) => {
          if (alive.current) insert(inlineImageMarker(file.name, up.url));
        })
        .catch((err: unknown) => onError(err instanceof Error && err.message === 'too_large' ? 'inline_image_invalid' : 'upload_failed'))
        .finally(() => setUploading((n) => Math.max(0, n - 1)));
    }
    return true;
  };

  return {
    uploading: uploading > 0,
    onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.some((f) => f.type.startsWith('image/'))) {
        e.preventDefault();
        add(files);
      }
    },
    onDrop: (e: DragEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!files.some((f) => f.type.startsWith('image/'))) return;
      e.preventDefault();
      add(files);
    },
    onDragOver: (e: DragEvent<HTMLTextAreaElement>) => {
      if (Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'))) e.preventDefault();
    },
  };
}

/** Las imágenes que van dentro del correo, en miniatura debajo del campo (para ver qué sale sin leer las marcas). */
export function InlineImageStrip({ text, uploading }: { text: string; uploading: boolean }) {
  const t = useTranslations('inbox.composer');
  const images = inlineImagesIn(text);
  if (!images.length && !uploading) return null;
  return (
    <div className="ib-inline-images" data-testid="compose-inline-images">
      <ul aria-label={t('inlineImages')}>
        {images.map((img) => (
          <li key={img.url}>
            {/* eslint-disable-next-line @next/next/no-img-element -- archivo propio con sesión, no una imagen pública */}
            <img src={img.url} alt={img.alt} loading="lazy" />
          </li>
        ))}
      </ul>
      {uploading && (
        <span className="ib-dim" role="status">
          {t('inlineImageUploading')}
        </span>
      )}
    </div>
  );
}
