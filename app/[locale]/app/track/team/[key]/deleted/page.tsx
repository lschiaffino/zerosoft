import { notFound, redirect } from 'next/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { canAccessTrackProject, getProject, getProjectBySlug } from '@/lib/track-data';
import { listDeletedIssues, TRASH_DAYS } from '@/lib/track-trash';
import { isTeamGuest } from '@/lib/track-team-roles';
import DeletedIssues from '@/components/track/DeletedIssues';

export const dynamic = 'force-dynamic';

/**
 * "Borrados hace poco" de un team (/app/track/team/WEB/deleted), como Linear: lo borrado en los últimos 30 días,
 * con Restaurar y Borrar del todo. Solo para quien ve el team: un team privado da 404 a quien no es miembro.
 */
export default async function TeamDeletedPage(props: { params: Promise<{ locale: string; key: string }> }) {
  const { locale, key } = await props.params;
  const param = decodeURIComponent(key);
  const user = await requireUser(locale);
  const ws = user.team?.id ?? user.id;
  const project = (await getProjectBySlug(param.toLowerCase(), ws)) ?? (await getProject(param));
  if (!project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) notFound();
  const canonical = project.slug.toUpperCase();
  if (param !== canonical) redirect(`/${locale}/app/track/team/${encodeURIComponent(canonical)}/deleted`);

  const [deleted, guest] = await Promise.all([listDeletedIssues(project.id), isTeamGuest(project, realUserId(user))]);
  return (
    <DeletedIssues
      projectId={project.id}
      teamName={project.name}
      teamHref={`/app/track/team/${encodeURIComponent(canonical)}`}
      initial={deleted}
      days={TRASH_DAYS}
      canRestore={!guest}
      canPurge={isWorkspaceAdmin(user)}
    />
  );
}
