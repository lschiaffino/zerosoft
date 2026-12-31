'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SIGNATURE_MAX } from '@/lib/crm-email-signature-shared';
import { plainToMarkdown } from '@/lib/crm-note-format';
import type { Mentionable } from '@/lib/crm-mentions';
import type { RichEditorHandle, UploadResult } from '@/components/track/RichEditor';
import NoteEditor from './RichNote';

const NO_PEOPLE: Mentionable[] = [];

/**
 * Ajustes › Integraciones › Firma de email: la firma de quien está logueado
 * (lib/crm-email-signature.ts). Con formato (negrita, cursiva, links con
 * texto), como la de HubSpot; va al final de los emails que manda desde una
 * ficha, si deja el tilde puesto en el composer. Una firma de antes, en texto
 * plano, se abre tal como se leía y queda con formato al guardarla. Puede llevar una imagen (un logo): se sube con
 * el botón, pegándola o soltándola en el editor, y viaja dentro de cada email.
 */
const IMAGE_RE = /!\[[^\]\n]*\]\([^()\s]+\)/g;
const IMAGES_MAX = 2;
export default function EmailSignatureSetting({ initial, initialFormat = 'text' }: { initial: string; initialFormat?: 'text' | 'md' }) {
  const t = useTranslations('crm');
  const [text, setText] = useState(() => (initialFormat === 'md' ? initial : plainToMarkdown(initial)));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const editorRef = useRef<RichEditorHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageCount = (text.match(IMAGE_RE) ?? []).length;

  /** Sube una imagen para la firma. El editor la deja donde está el cursor (pegar, soltar); el botón, al final. */
  async function upload(file: File): Promise<UploadResult | null> {
    setError(null);
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
      setError(t('settings.signatureImageType'));
      return null;
    }
    if (file.size > 1024 * 1024) {
      setError(t('settings.signatureImageTooLarge'));
      return null;
    }
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/crm/email-settings/personal/image', { method: 'POST', body: form }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { url?: string; filename?: string; error?: string } | null;
    if (!res?.ok || !body?.url) {
      setError(
        body?.error === 'signature_image_too_large'
          ? t('settings.signatureImageTooLarge')
          : body?.error === 'signature_image_type'
            ? t('settings.signatureImageType')
            : t('errors.generic'),
      );
      return null;
    }
    return { url: body.url, filename: body.filename ?? file.name, image: true };
  }

  async function addImage(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    const done = await upload(file);
    setUploading(false);
    if (!done) return;
    const current = editorRef.current?.getMarkdown() ?? text;
    const next = `${current.replace(/\s+$/, '')}${current.trim() ? '\n\n' : ''}![${done.filename.replace(/[[\]\n]/g, ' ')}](${done.url})`;
    editorRef.current?.setMarkdown(next);
    setText(next);
    setSaved(false);
  }

  async function save() {
    setBusy(true);
    setSaved(false);
    setError(null);
    const res = await fetch('/api/crm/email-settings/personal', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: text, signatureFormat: 'md' }),
    }).catch(() => null);
    setBusy(false);
    const body = (await res?.json().catch(() => null)) as { signature?: string; error?: string } | null;
    if (!res?.ok || typeof body?.signature !== 'string') {
      setError(body?.error === 'signature_too_long' ? t('settings.signatureTooLong', { max: SIGNATURE_MAX }) : t('errors.generic'));
      return;
    }
    setSaved(true);
  }

  return (
    <div className="ui-field" data-testid="crm-email-signature">
      <span className="label" id="crm-email-signature-label">
        {t('settings.signatureLabel')}
      </span>
      <div className="sig-editor" aria-describedby="crm-email-signature-help">
        <NoteEditor
          ref={editorRef}
          onUpload={upload}
          value={text}
          onChange={(md) => {
            setText(md);
            setSaved(false);
          }}
          people={NO_PEOPLE}
          ariaLabel={t('settings.signatureLabel')}
          placeholder={t('settings.signaturePlaceholder')}
          testId="crm-email-signature-input"
        />
      </div>
      {text.length > SIGNATURE_MAX && (
        <p className="form-error" role="alert">
          {t('settings.signatureTooLong', { max: SIGNATURE_MAX })}
        </p>
      )}
      <p className="ui-help" id="crm-email-signature-help">
        {t('settings.signatureHelp')}
      </p>
      <div className="form-actions">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          hidden
          data-testid="crm-email-signature-image-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void addImage(file);
          }}
        />
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={uploading || imageCount >= IMAGES_MAX}
          onClick={() => fileRef.current?.click()}
          data-testid="crm-email-signature-image"
        >
          {uploading ? t('settings.signatureImageUploading') : t('settings.signatureImageAdd')}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy || uploading || text.length > SIGNATURE_MAX} onClick={() => void save()} data-testid="crm-email-signature-save">
          {t('common.save')}
        </button>
        {saved && (
          <span className="saved-note" role="status">
            {t('common.saved')}
          </span>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
