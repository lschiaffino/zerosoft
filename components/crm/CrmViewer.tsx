'use client';

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { defaultOptionSets, optionHelpers, type OptionHelpers, type OptionSets } from '@/lib/crm-property-options-shared';
import { customPropertyLabel, type LabelEntity } from '@/lib/crm-property-labels-shared';

interface CrmViewerValue {
  isAdmin: boolean;
  personId: string;
  /** Opciones de las propiedades del workspace (lifecycle, lead status, deal type, prioridad; Ajustes › Datos). */
  options: OptionSets;
  /** Nombres propios de las propiedades de fábrica (clave de traducción → nombre; Ajustes › Datos). */
  labels: Record<string, string>;
}

const FACTORY = defaultOptionSets();
const NO_LABELS: Record<string, string> = {};

/** Quién mira el CRM: si es admin (pistas de configuración) y su persona (dueña de lo que registra). */
const CrmViewerContext = createContext<CrmViewerValue>({ isAdmin: false, personId: '', options: FACTORY, labels: NO_LABELS });

export function CrmViewerProvider({
  isAdmin,
  personId = '',
  options = FACTORY,
  labels = NO_LABELS,
  children,
}: {
  isAdmin: boolean;
  personId?: string;
  options?: OptionSets;
  labels?: Record<string, string>;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ isAdmin, personId, options, labels }), [isAdmin, personId, options, labels]);
  return <CrmViewerContext.Provider value={value}>{children}</CrmViewerContext.Provider>;
}

export function useCrmAdmin(): boolean {
  return useContext(CrmViewerContext).isAdmin;
}

/** La persona que mira ('' fuera del CRM). */
export function useCrmPersonId(): string {
  return useContext(CrmViewerContext).personId;
}

/**
 * Nombres y opciones de las propiedades con opciones del workspace (lifecycle, lead status, deal type, prioridad): las
 * renombradas con su nombre, las archivadas fuera de los selectores (salvo el
 * valor actual) y marcadas en los filtros. Fuera del CRM, las de fábrica.
 */
export function useCrmOptions(): OptionHelpers {
  const t = useTranslations('crm');
  const sets = useContext(CrmViewerContext).options;
  return useMemo(
    () =>
      optionHelpers(
        sets,
        (prop, v) => (t.has(`enums.${prop}.${v}`) ? t(`enums.${prop}.${v}`) : v),
        (label) => t('propertyOptions.archivedName', { name: label }),
      ),
    [sets, t],
  );
}

/**
 * El nombre propio de una propiedad de fábrica del workspace, o null si tiene
 * el de siempre (lib/crm-property-labels-shared.ts customPropertyLabel).
 */
export function useCrmPropertyLabel(): (entity: LabelEntity, property: string) => string | null {
  const labels = useContext(CrmViewerContext).labels;
  return useCallback((entity: LabelEntity, property: string) => customPropertyLabel(labels, entity, property), [labels]);
}
