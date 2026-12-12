'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useRouter } from '@/i18n/navigation';
import RecordPreview, { type PreviewObject } from './RecordPreview';
import RecordNameCell from './RecordNameCell';
import { PreviewNav } from './RecordNav';

const OpenPreview = createContext<((id: string) => void) | null>(null);

/**
 * Vista previa lateral en la tabla de un objeto propio, como en contactos o
 * empresas: un clic en el nombre abre el registro al costado (editable, con
 * sus vínculos y acciones rápidas) y Anterior / Siguiente caminan por las
 * filas de la página. La tabla sigue siendo del servidor: solo la celda del
 * nombre es de acá (ObjectRecordNameCell).
 */
export function ObjectPreviewHost({
  ids,
  object,
  locale,
  owners,
  children,
}: {
  ids: string[];
  object: PreviewObject;
  locale: string;
  owners: Array<{ value: string; label: string }>;
  children: ReactNode;
}) {
  const router = useRouter();
  const [previewId, setPreviewId] = useState<string | null>(null);
  // Al cerrar, la tabla toma lo que se editó en el panel (nombre, propiedades, owner).
  const close = useCallback(() => {
    setPreviewId(null);
    router.refresh();
  }, [router]);
  return (
    <OpenPreview.Provider value={setPreviewId}>
      {children}
      {previewId && (
        <RecordPreview
          type="object"
          object={object}
          id={previewId}
          locale={locale}
          owners={owners}
          onClose={close}
          nav={<PreviewNav ids={ids} id={previewId} onStep={setPreviewId} />}
        />
      )}
    </OpenPreview.Provider>
  );
}

/** Nombre del registro en la tabla: abre la vista previa (en el teléfono, o con Cmd/Ctrl, la ficha). */
export function ObjectRecordNameCell({ id, href, name }: { id: string; href: string; name: string }) {
  const open = useContext(OpenPreview);
  return <RecordNameCell href={href} name={name} onPreview={() => open?.(id)} />;
}
