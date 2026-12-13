/**
 * Quién exporta del CRM: owner y admins por su rol, y un member si un admin le
 * dio el permiso `crm.export` (lib/capabilities.ts) y usa el CRM. Un guest,
 * nunca. Lo que sale es siempre lo que la persona ve (su alcance y sus
 * permisos por campo): eso lo resuelven las rutas de export.
 */
import { can } from './roles';
import { isWorkspaceAdmin, type SessionUser } from './session';

export function canExportCrm(user: SessionUser): boolean {
  return isWorkspaceAdmin(user) || can(user, 'crm.export');
}
