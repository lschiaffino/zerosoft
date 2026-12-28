import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { userCanUseApp } from '@/lib/workspace';
import { crewActorOf } from '@/lib/crew/http';
import { getTask, listRepoEnvs, listRepos, listTasks, prTextAvailable, settleTask } from '@/lib/crew/core';
import { runnerState, workspacesReady } from '@/lib/crew/runner';
import { listModelKeys, workspaceModelKeys } from '@/lib/crew/keys';
import { spendState } from '@/lib/crew/spend';
import { crewIssueFor } from '@/lib/crew-track';
import { notifyPref } from '@/lib/crew/notify';
import CrewHome from '@/components/crew/CrewHome';
import CrewIde from '@/components/crew/CrewIde';
import { listWorkspaces } from '@/lib/crew/workspaces';
import CrewTask from '@/components/crew/CrewTask';
import CrewSettings from '@/components/crew/CrewSettings';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; zs?: string[] }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, zs = [] } = await props.params;
  const t = await getTranslations({ locale, namespace: 'crew' });
  return { title: `${t(zs[0] === 'settings' ? 'settings.title' : zs[0] === 'tasks' || zs[0] === 't' ? 'nav.tasks' : 'nav.workspaces')} · Crew` };
}

/**
 * Crew en una sola ruta (presupuesto de rutas): /app/crew (los workspaces, como Orca; ?w=<id> abre uno y ?new=1 el diálogo de uno nuevo),
 * /app/crew/tasks (las tareas que corren solas; ?new=1, y ?issue=<id de Track> para empezar desde un issue),
 * /app/crew/t/<id> y /app/crew/settings. /app/crew?issue= sigue yendo a las tareas (los links de Track).
 */
export default async function CrewPage(props: Props) {
  const { locale, zs = [] } = await props.params;
  const sp = await props.searchParams;
  setRequestLocale(locale);
  const user = await requireUser(locale);
  if (!userCanUseApp(user, 'crew') || user.role === 'guest') notFound();
  const actor = crewActorOf(user);
  const [section, id] = zs;

  switch (section) {
    case undefined: {
      // ?issue= solo (links viejos de Track) va a las tareas; con ?new=1 abre un workspace nuevo desde el issue.
      if (sp.issue && sp.new !== '1') redirect(`/${locale}/app/crew/tasks?issue=${encodeURIComponent(sp.issue)}`);
      const [workspaces, { repos, connections }, keys, fromIssue] = await Promise.all([
        listWorkspaces(actor),
        listRepos(actor),
        workspaceModelKeys(actor.ws),
        sp.issue ? crewIssueFor(user, sp.issue) : null,
      ]);
      return (
        <CrewIde
          initialWorkspaces={workspaces}
          repos={repos}
          connections={connections}
          ready={workspacesReady()}
          fake={runnerState(keys).fake}
          ownKeys={runnerState(keys).workspaceKeys ?? []}
          initialOpen={typeof sp.w === 'string' ? sp.w : ''}
          fromIssue={fromIssue}
        />
      );
    }
    case 'tasks': {
      const [tasks, { repos, connections }, fromIssue, keys] = await Promise.all([
        listTasks(actor),
        listRepos(actor),
        sp.issue ? crewIssueFor(user, sp.issue) : null,
        workspaceModelKeys(actor.ws),
      ]);
      return (
        <CrewHome
          initialTasks={tasks}
          repos={repos}
          connections={connections}
          runner={runnerState(keys)}
          openNew={sp.new === '1' || !!fromIssue}
          fromIssue={fromIssue}
          canPlan={prTextAvailable()}
        />
      );
    }
    case 't': {
      let task = await getTask(actor, id ?? '');
      if (!task) notFound();
      if (task.status === 'running' && (await settleTask(task.id).catch(() => false))) task = await getTask(actor, task.id);
      if (!task) notFound();
      // El issue de Track solo si quien mira lo ve (una tarea compartida puede venir de un team privado).
      const issue = task.trackIssueId ? await crewIssueFor(user, task.trackIssueId) : null;
      return <CrewTask key={task.id} initial={task} trackIssue={issue ? { id: issue.issueId, identifier: issue.identifier } : null} prText={task.mine && prTextAvailable()} />;
    }
    case 'settings': {
      const [{ repos, connections }, { envs, canEdit }, modelKeys, keys, spend, notify] = await Promise.all([
        listRepos(actor),
        listRepoEnvs(actor),
        listModelKeys(actor),
        workspaceModelKeys(actor.ws),
        spendState(actor.ws),
        notifyPref(actor.ws, actor.person),
      ]);
      return (
        <CrewSettings
          runner={runnerState(keys)}
          connections={connections}
          repos={repos.length}
          envs={envs}
          canEditEnvs={canEdit}
          modelKeys={modelKeys.keys}
          canEditKeys={modelKeys.canEdit}
          spend={spend}
          canEditSpend={!!actor.admin}
          notify={notify}
        />
      );
    }
    default:
      notFound();
  }
}
