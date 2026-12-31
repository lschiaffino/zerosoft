'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import CopyButton from '@/components/link/CopyButton';
import { SNIPPET_LANGS, type SnippetLang } from '@/lib/relay/snippets';
import type { RelayNumber } from '@/lib/relay/core';

/** Un bloque de código para copiar: título, botón y el texto en mono, que corta las líneas largas en vez de ensanchar la página. */
export function CodeBlock({ label, code, testid, actions }: { label: string; code: string; testid?: string; actions?: ReactNode }) {
  return (
    <div className="ry-code">
      <div className="ry-code-head">
        <span className="label">{label}</span>
        <span className="ry-code-actions">
          {actions}
          <CopyButton text={code} className="btn btn-ghost btn-sm" />
        </span>
      </div>
      <pre className="data ry-pre" tabIndex={0} data-testid={testid}>
        {code}
      </pre>
    </div>
  );
}

const LANG_LABEL: Record<SnippetLang, string> = { curl: 'curl', node: 'Node.js', python: 'Python' };

export function LangTabs({ value, onChange }: { value: SnippetLang; onChange: (lang: SnippetLang) => void }) {
  const t = useTranslations('relay');
  return (
    <div className="ui-tabs ry-tabs" role="tablist" aria-label={t('snippet.language')}>
      {SNIPPET_LANGS.map((lang) => (
        <button key={lang} type="button" role="tab" className="ui-tab" aria-selected={value === lang} onClick={() => onChange(lang)} data-testid={`relay-lang-${lang}`}>
          {LANG_LABEL[lang]}
        </button>
      ))}
    </div>
  );
}

const TONE: Record<string, string> = {
  connected: 'badge-ok',
  delivered: 'badge-ok',
  read: 'badge-ok',
  sent: 'badge-info',
  received: 'badge-outline',
  pending: 'badge-warn',
  failed: 'badge-bad',
};

/** Estado de un número o de un mensaje, con el texto traducido si lo hay (si no, el código tal cual). */
export function StatusBadge({ status, group }: { status: string; group: 'number' | 'message' | 'delivery' }) {
  const t = useTranslations('relay');
  const key = `status.${group}.${status}`;
  return <span className={`badge ${TONE[status] ?? 'badge-outline'}`}>{t.has(key) ? t(key) : status}</span>;
}

/** El primer número conectado (si no hay, el primero). */
export function firstNumberId(numbers: readonly RelayNumber[]): string {
  return (numbers.find((n) => n.status === 'connected') ?? numbers[0])?.id ?? '';
}

/** Opciones de "Desde el número": los que no están conectados se ven, con su estado, y no se pueden elegir. */
export function NumberOptions({ numbers }: { numbers: readonly RelayNumber[] }) {
  const t = useTranslations('relay');
  return (
    <>
      {numbers.map((n) => {
        const key = `status.number.${n.status}`;
        return (
          <option key={n.id} value={n.id} disabled={n.status !== 'connected'}>
            {n.name}
            {n.phone ? ` ${n.phone}` : ''}
            {n.status !== 'connected' ? ` (${t.has(key) ? t(key) : n.status})` : ''}
          </option>
        );
      })}
    </>
  );
}

/** Un teléfono de ejemplo que no es de nadie (rango reservado para ficción). */
export const SAMPLE_TO = '+15555550100';
