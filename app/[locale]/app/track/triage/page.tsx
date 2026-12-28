import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { canAccessTrackProject, getProject, getProjectBySlug, listProjects } from '@/lib/track-data';
import { teamPath } from '@/lib/track-routes';
import { pickTriageTeam } from '@/lib/track-triage-target';

export const dynamic = 'force-dynamic';

/** Tope de páginas de 100 teams que se recorren buscando uno con triage (5.000 teams). */
const MAX_PAGES = 50;

/**
 * G T (como Linear): el triage del team que se estaba mirando (?team=, id o
 * clave) o, si no, el primero con issues esperando o con triage prendido.
 *
 * El team pedido se busca directo (con más de 100 teams no entraba en la
 * primera página y G T abría el triage de otro team).
 */
export default async function Page(props: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const teamId = user.team?.id ?? null;
  const ws = teamId ?? user.id;
  const raw = (await props.searchParams)?.team;
  const wanted = typeof raw === 'string' ? raw.trim() : '';

  if (wanted) {
    const project = (await getProject(wanted)) ?? (await getProjectBySlug(wanted.toLowerCase(), ws));
    if (project && project.status === 'active' && (await canAccessTrackProject(project, teamId, user.id))) {
      redirect(`/${locale}${teamPath(project)}?tab=triage`);
    }
  }

  const pages: Array<Awaited<ReturnType<typeof listProjects>>['rows']> = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { rows, total } = await listProjects(teamId, user.id, { page, pageSize: 100 });
    pages.push(rows);
    // Uno con issues esperando gana: no hace falta seguir pidiendo páginas.
    if (rows.some((p) => p.status === 'active' && (p.triage_count ?? 0) > 0)) break;
    if (rows.length < 100 || page * 100 >= total) break;
  }
  const team = pickTriageTeam(pages.flat());
  if (!team) redirect(`/${locale}/app/track/teams`);
  redirect(`/${locale}${teamPath(team)}?tab=triage`);
}
