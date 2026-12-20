import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { canAccessTrackProject, getProject, getProjectBySlug, listCycles } from '@/lib/track-data';
import { activeCycle } from '@/lib/track-tasks';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * El cycle en curso de un team (/track/team/MOB/cycles/current, y G C desde el team), como "Current cycle" en
 * Linear: abre su vista de trabajo. Sin cycle en curso, la lista de cycles del team.
 */
export default async function TeamCurrentCyclePage(props: { params: Promise<{ locale: string; key: string }> }) {
  const { locale, key } = await props.params;
  const param = decodeURIComponent(key);
  const user = await requireUser(locale);
  const ws = user.team?.id ?? user.id;
  const project = UUID_RE.test(param)
    ? ((await getProject(param)) ?? (await getProjectBySlug(param.toLowerCase(), ws)))
    : ((await getProjectBySlug(param.toLowerCase(), ws)) ?? (await getProject(param)));
  if (!project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) notFound();
  // Un cycle cerrado a mano antes de su fecha ya no es el que está en curso.
  const open = (await listCycles(project.id)).filter((c) => !c.completed_at);
  const current = activeCycle(open, new Date().toISOString().slice(0, 10));
  redirect(current ? `/${locale}/app/track/cycles/${current.id}` : `/${locale}/app/track/cycles?team=${encodeURIComponent(project.slug.toUpperCase())}`);
}
