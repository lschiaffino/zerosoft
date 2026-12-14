'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { parsePatch } from '@/lib/crew/types';

/**
 * El diff de una tarea, archivo por archivo, con números de línea viejos y nuevos. Cada archivo se pliega
 * (<details>, abierto por defecto). Las líneas largas hacen scroll dentro de su archivo, nunca en la página.
 */
export default function DiffView({ patch, truncated }: { patch: string; truncated: boolean }) {
  const t = useTranslations('crew.diff');
  const files = useMemo(() => parsePatch(patch), [patch]);
  if (!files.length) return null;
  return (
    <div className="cw-diff" data-testid="crew-diff">
      {truncated && <p className="ui-help">{t('truncated')}</p>}
      {files.map((f) => (
        <details key={`${f.oldPath}>${f.path}`} className="cw-diff-file" open data-testid="crew-diff-file">
          <summary className="cw-diff-head">
            <span className="cw-diff-path cw-mono">{f.status === 'renamed' ? `${f.oldPath} → ${f.path}` : f.path}</span>
            <span className="cw-diff-kind">{t(`kind.${f.status}`)}</span>
            <span className="cw-stat num">
              <span className="cw-add">+{f.additions}</span> <span className="cw-del">−{f.deletions}</span>
            </span>
          </summary>
          {f.binary ? (
            <p className="cw-diff-note">{t('binary')}</p>
          ) : (
            <div className="cw-diff-scroll" tabIndex={0} role="region" aria-label={f.path}>
              <table className="cw-diff-table">
                <tbody>
                  {f.lines.map((l, i) =>
                    l.kind === 'hunk' ? (
                      <tr key={i} className="cw-dl is-hunk">
                        <td colSpan={3}>{l.text}</td>
                      </tr>
                    ) : (
                      <tr key={i} className={`cw-dl is-${l.kind}`}>
                        <td className="cw-ln num" aria-hidden="true">
                          {l.oldNo ?? ''}
                        </td>
                        <td className="cw-ln num" aria-hidden="true">
                          {l.newNo ?? ''}
                        </td>
                        <td className="cw-code">
                          <span className="sr-only">{l.kind === 'add' ? t('added') : l.kind === 'del' ? t('removed') : ''}</span>
                          <span aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                          {l.text}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </details>
      ))}
    </div>
  );
}
