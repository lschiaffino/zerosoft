import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { listAgentOptions } from '@/lib/agents';
import { getFlow, lastOutputs, listFlows, listFlowWebhooks } from '@/lib/flow';
import { flowCodeAvailable } from '@/lib/flow-code';
import { listCredentials } from '@/lib/flow-credentials';
import { listTables } from '@/lib/flow-tables';
import { listFolders } from '@/lib/flow-folders';
import { listVariables } from '@/lib/flow-variables';
import { listRobots } from '@/lib/robots';
import { listProjects } from '@/lib/track-data';
import { canUseCrew } from '@/lib/crew-track';
import { crewActorOf } from '@/lib/crew/http';
import { listRepos } from '@/lib/crew/core';
import { canEditFlows, runViewer } from '@/lib/flow-http';
import FlowEditor from '@/components/flow/FlowEditor';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Flow' };

export default async function FlowEditorPage(props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ run?: string | string[] }>;
}) {
  const { locale, id } = await props.params;
  const { run } = await props.searchParams;
  const user = await requireUser(locale);
  const flow = await getFlow(user.id, id, user.actingUser?.id ?? user.id);
  if (!flow) notFound();
  const canEdit = canEditFlows(user);
  const [credentials, flows, agents, robots, tables, folders, variables, trackProjects, crewRepos] = await Promise.all([
    listCredentials(user.id),
    listFlows(user.id),
    listAgentOptions(user.id),
    listRobots(user.id),
    listTables(user.id),
    listFolders(user.id),
    listVariables(user.id, user.actingUser?.id ?? user.id),
    // Los mismos teams que ve la persona en Track (el paso igual valida el acceso al correr).
    listProjects(user.team?.id ?? null, user.id, { pageSize: 100 }).then((r) => r.rows),
    // Repos de Crew de quien edita (sin Crew, el nodo no aparece). Solo lee Fleet: sin red ni escrituras.
    canUseCrew(user)
      ? listRepos(crewActorOf(user))
          .then((r) => r.repos.map((x) => x.repo))
          .catch(() => [] as string[])
      : Promise.resolve(undefined),
  ]);
  return (
    <FlowEditor
      key={flow.id}
      flow={flow}
      canEdit={canEdit}
      webhooks={canEdit ? await listFlowWebhooks(user.id, id) : []}
      lastOutputs={await lastOutputs(user.id, id, runViewer(user))}
      folders={folders.map((d) => ({ id: d.id, name: d.name }))}
      variableKeys={variables.map((v) => v.key)}
      initialRunId={typeof run === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(run) ? run : null}
      refs={{
        credentials: credentials.map((c) => ({ id: c.id, name: c.name, type: c.type })),
        flows: flows.map((f) => ({ id: f.id, name: f.name })),
        agents: agents.map((a) => ({ id: a.id, name: a.name })),
        robots: robots.map((r) => ({
          id: r.id,
          name: r.name,
          inputs: r.inputs.map((d) => ({ name: d.name, label: d.label, required: d.required, default: d.default })),
        })),
        tables: tables.map((x) => ({ id: x.id, name: x.name, columns: x.columns })),
        trackProjects: trackProjects.map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
        crewRepos,
        codeAvailable: flowCodeAvailable(),
      }}
    />
  );
}
