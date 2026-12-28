/**
 * CRM — "limitar quién edita deals en estas etapas" (crm_pipelines.edit_rule,
 * lib/crm-pipeline-rules.ts) en las rutas de lo que cuelga del deal: line
 * items, archivos, splits, respuestas de playbook y propuestas de la IA tras
 * una llamada. Lo cumplen las personas sin rol de admin desde la app, como el
 * PATCH y el move del deal; owners, admins, workflows y la API pública no.
 * Server-only.
 */
import { isWorkspaceAdmin, realUserId, type SessionUser } from './session';
import { dealIdStageLocked } from './crm';
import { crmError } from './crm-http';
import type { NextResponse } from 'next/server';

/** ¿La persona logueada no puede tocar el deal `dealId` por la etapa en la que está? */
export async function sessionDealLocked(user: SessionUser, dealId: string): Promise<boolean> {
  if (isWorkspaceAdmin(user)) return false;
  return dealIdStageLocked(user.id, dealId, realUserId(user));
}

/** 403 `stage_locked` si la persona no puede tocar el deal; null si puede. */
export async function guardDealStageLock(user: SessionUser, dealId: string): Promise<NextResponse | null> {
  return (await sessionDealLocked(user, dealId)) ? crmError(403, 'stage_locked') : null;
}
