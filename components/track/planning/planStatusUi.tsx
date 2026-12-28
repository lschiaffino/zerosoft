'use client';

/**
 * Estados de project propios en la interfaz: nombre visible (el propio o el de
 * fábrica traducido), glifo con su color y las opciones del selector según el
 * team líder del project (lib/track-plan-status-core).
 */
import { useTranslations } from 'next-intl';
import type { KeyPickerOption } from '@/components/track/KeyPicker';
import { availablePlanStatuses, planStatusName, type PlanStatusDef, type TeamParents } from '@/lib/track-plan-status-core';
import type { PlanStatus } from '@/lib/track-planning-schema';
import { PlanStatusIcon } from './shared';

type StatusLike = Pick<PlanStatusDef, 'id' | 'name' | 'color' | 'category'>;

export function usePlanStatusLabel(): (s: Pick<StatusLike, 'name' | 'category'> | null | undefined, category: PlanStatus) => string {
  const t = useTranslations('trackPlanning');
  return (s, category) => planStatusName(s, (c) => t(`status.${c}`), category);
}

export function PlanStatusGlyph({ def, status }: { def: Pick<StatusLike, 'color' | 'category'> | null | undefined; status: PlanStatus }) {
  return <PlanStatusIcon status={def?.category ?? status} color={def?.color} />;
}

/** Opciones del selector de estado de un project: los que valen para su team líder (o los que hereda de su padre). */
export function planStatusOptions(
  all: PlanStatusDef[] | undefined,
  leadTeamId: string | null | undefined,
  label: (s: StatusLike, category: PlanStatus) => string,
  parents: TeamParents = {},
): KeyPickerOption[] {
  return availablePlanStatuses(all ?? [], leadTeamId, parents).map((s) => ({
    value: s.id,
    label: label(s, s.category),
    icon: <PlanStatusIcon status={s.category} color={s.color} />,
  }));
}
