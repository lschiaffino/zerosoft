'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** Ancho máximo de una página dibujada; en un panel angosto, el ancho del panel. */
const MAX_WIDTH = 900;

function bytesOf(dataUrl: string): Uint8Array {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Un PDF del repo de un workspace, dibujado con pdf.js en canvas: sin capa de texto ni de anotaciones, sin XFA y sin
 * ejecutar nada del archivo (pdf.js solo corre el JavaScript de un PDF en su visor con sandbox, que acá no se usa). Las
 * páginas se dibujan cuando se acercan a la vista, así un PDF largo no arma cien canvas en el teléfono.
 */
export default function PdfView({ dataUrl, label }: { dataUrl: string; label: string }) {
  const t = useTranslations('crew.ide.files');
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [ratios, setRatios] = useState<number[]>([]);
  const [error, setError] = useState(false);
  const [near, setNear] = useState<Set<number>>(() => new Set([0, 1]));

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(160, Math.min(MAX_WIDTH, Math.floor(el.clientWidth) - 2)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: { destroy: () => Promise<void> } | null = null;
    setDoc(null);
    setRatios([]);
    setError(false);
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      const loading = pdfjs.getDocument({ data: bytesOf(dataUrl), enableXfa: false, disableAutoFetch: true, stopAtErrors: false });
      task = loading;
      const loaded = await loading.promise;
      // La proporción de la primera página vale para las demás hasta que cada una se dibuja con la suya.
      const first = (await loaded.getPage(1)).getViewport({ scale: 1 });
      if (cancelled) return;
      setRatios(Array.from({ length: loaded.numPages }, () => first.height / Math.max(1, first.width)));
      setDoc(loaded);
    })().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [dataUrl]);

  useEffect(() => {
    const el = wrap.current;
    if (!el || !doc || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) =>
        setNear((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const i = Number((e.target as HTMLElement).dataset.page) - 1;
            if (e.isIntersecting) next.add(i);
            else next.delete(i);
          }
          return next;
        }),
      { root: el, rootMargin: '800px 0px' },
    );
    for (const p of Array.from(el.querySelectorAll('.cw-pdf-page'))) io.observe(p);
    return () => io.disconnect();
  }, [doc, width]);

  return (
    <div
      ref={wrap}
      className="cw-files-pdf"
      role="document"
      aria-label={label}
      aria-busy={!doc && !error}
      data-pages={doc?.numPages ?? 0}
      data-testid="crew-files-pdf"
    >
      {error && (
        <p className="ui-error" role="alert" data-testid="crew-files-pdf-error">
          {t('pdfError')}
        </p>
      )}
      {!doc && !error && <p className="ui-help">{t('loading')}</p>}
      {doc &&
        width > 0 &&
        ratios.map((r, i) => (
          <div key={i} className="cw-pdf-page" data-page={i + 1} style={{ width, minHeight: Math.round(width * r) }}>
            {near.has(i) && (
              <PdfCanvas
                doc={doc}
                index={i}
                width={width}
                onRatio={(nr) => setRatios((prev) => (Math.abs((prev[i] ?? 0) - nr) < 0.001 ? prev : prev.map((x, j) => (j === i ? nr : x))))}
              />
            )}
            <span className="cw-pdf-num ui-help" aria-hidden>
              {t('pdfPage', { n: i + 1, total: ratios.length })}
            </span>
          </div>
        ))}
    </div>
  );
}

function PdfCanvas({ doc, index, width, onRatio }: { doc: PDFDocumentProxy; index: number; width: number; onRatio: (r: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ratioRef = useRef(onRatio);
  ratioRef.current = onRatio;
  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    (async () => {
      const page = await doc.getPage(index + 1);
      const canvas = ref.current;
      if (cancelled || !canvas) return;
      const base = page.getViewport({ scale: 1 });
      ratioRef.current(base.height / Math.max(1, base.width));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${Math.round(viewport.height / dpr)}px`;
      task = page.render({ canvas, viewport, annotationMode: 0 } as unknown as Parameters<typeof page.render>[0]);
      await task.promise;
      if (!cancelled) canvas.dataset.drawn = 'true';
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, index, width]);
  return <canvas ref={ref} className="cw-pdf-canvas" aria-hidden data-testid="crew-files-pdf-canvas" />;
}
