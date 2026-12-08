/** Viewer del historial de importaciones a partir de la sesión. Server-only. */
import { isWorkspaceAdmin, realUserId, type SessionUser } from './session';
import { sessionScope } from './crm-visibility';
import type { ImportHistoryViewer } from './crm-import-history';

export async function sessionImportViewer(user: SessionUser): Promise<ImportHistoryViewer> {
  return {
    workspaceId: user.id,
    personId: realUserId(user),
    admin: isWorkspaceAdmin(user),
    scope: await sessionScope(user),
    email: user.actingUser?.email ?? user.email,
  };
}
