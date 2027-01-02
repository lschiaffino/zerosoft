'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { applyCommand, checkoutCommand, patchExportInfo, patchFileName } from '@/lib/crew/patch-export';

/**
 * "Usar en tu máquina", arriba del diff: bajar o copiar los cambios como .patch para `git apply`, y el comando para
 * traer la rama cuando ya está en GitHub (con un PR abierto). Un panel en línea, no un menú flotante: Esc lo cierra y
 * devuelve el foco al botón.
 */
export default function PatchExport({
  patch,
  truncated,
  branch,
  baseBranch,
  pushed,
  behind = false,
}: {
  patch: string;
  truncated: boolean;
  branch: string;
  baseBranch: string;
  pushed: boolean;
  /** La rama de GitHub todavía no tiene lo último (hay cambios sin subir al PR). */
  behind?: boolean;
}) {
  const t = useTranslations('crew.local');
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const info = useMemo(() => patchExportInfo(patch, truncated), [patch, truncated]);
  const file = patchFileName(branch);
  const apply = applyCommand(file);
  const checkout = pushed ? checkoutCommand(branch) : null;

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(''), 2500);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('failed');
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-diff' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const cmd = (what: string, text: string) => (
    <div className="cw-local-cmd">
      <code className="cw-mono" data-testid={`crew-local-${what}-cmd`}>
        {text}
      </code>
      <button type="button" className="btn" onClick={() => void copy(what, text)} aria-label={t('copyCmd', { cmd: text })} data-testid={`crew-local-${what}-copy`}>
        {t('copy')}
      </button>
    </div>
  );

  return (
    <div
      className="cw-local"
      data-testid="crew-local"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="btn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        data-testid="crew-local-toggle"
      >
        {t('toggle')}
      </button>
      {open && (
        <div
          id={panelId}
          className="cw-local-panel"
          role="region"
          aria-label={t('toggle')}
          data-testid="crew-local-panel"
        >
          {info.ok ? (
            <>
              <p className="ui-help">{t('lead', { base: baseBranch })}</p>
              <div className="cw-actions">
                <button type="button" className="btn" onClick={download} data-testid="crew-local-download">
                  {t('download')}
                </button>
                <button type="button" className="btn" onClick={() => void copy('patch', patch)} data-testid="crew-local-copy-patch">
                  {t('copyPatch')}
                </button>
              </div>
              <p className="ui-help">{t('applyLead')}</p>
              {cmd('apply', apply)}
              {info.binary.length > 0 && (
                <p className="ui-help cw-local-warn" data-testid="crew-local-binary">
                  {t('binary', { n: info.binary.length })}{' '}
                  {info.binary.map((p, i) => (
                    <Fragment key={p}>
                      {i > 0 && ', '}
                      <span className="cw-mono">{p}</span>
                    </Fragment>
                  ))}
                </p>
              )}
              {info.redacted && (
                <p className="ui-help cw-local-warn" data-testid="crew-local-redacted">
                  {t('redacted')}
                </p>
              )}
            </>
          ) : (
            <p className="ui-help" data-testid="crew-local-too-big">
              {checkout ? t('tooBigBranch') : t('tooBigPr')}
            </p>
          )}
          {checkout && (
            <>
              {info.ok && <p className="ui-help">{t('branchLead')}</p>}
              {cmd('checkout', checkout)}
              {behind && (
                <p className="ui-help cw-local-warn" data-testid="crew-local-behind">
                  {t('behind')}
                </p>
              )}
            </>
          )}
          <p className="ui-help cw-local-status" role="status" data-testid="crew-local-status">
            {copied === 'failed' ? t('copyFailed') : copied ? t(copied === 'patch' ? 'copiedPatch' : 'copiedCmd') : ''}
          </p>
        </div>
      )}
    </div>
  );
}
