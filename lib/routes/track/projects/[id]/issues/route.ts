import { after, NextRequest, NextResponse } from 'next/server';
import { emitEvent } from '@/lib/events';
import { withIdempotency } from '@/lib/offline-idempotency';
import { getCurrentUser, realUserId } from '@/lib/session';
import { validateIssueRefs } from '@/lib/track-bulk';
import { trackEventAudience } from '@/lib/track-access';
import { createIssue, getIssue, getProject, listIssues, canAccessTrackProject } from '@/lib/track-data';
import { isFormTemplate } from '@/lib/track-forms';
import { copySubIssues } from '@/lib/track-issue-copy';
import { createTemplateSubIssues } from '@/lib/track-template-apply';
import { getTemplate } from '@/lib/track-templates';
import { issueCreateSchema } from '@/lib/track-schema';
import { ISSUE_SORTS } from '@/lib/track-views';
import { decodeFilter, tzOffsetParam } from '@/lib/track-filter';
import { invalidBody, notFound, pageParams, sortParam, stringArrayParam, trackError, unauthorized, dayParam } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function accessibleProject(id: string, teamId: string | null, ownerId: string) {
  const project = await getProject(id);
  if (!project) return null;
  if (!(await canAccessTrackProject(project, teamId, ownerId))) return null;
  return project;
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const project = await accessibleProject(params.id, user.team?.id ?? null, user.id);
  if (!project) return notFound();

  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pageParams(sp);
  const result = await listIssues(params.id, {
    statusId: stringArrayParam(sp, 'statusId'),
    priority: stringArrayParam(sp, 'priority'),
    assigneeId: stringArrayParam(sp, 'assigneeId'),
    cycleId: stringArrayParam(sp, 'cycleId'),
    labelIds: stringArrayParam(sp, 'labelIds'),
    q: sp.get('q') ?? undefined,
    dueAfter: sp.get('dueAfter') ?? undefined,
    dueBefore: sp.get('dueBefore') ?? undefined,
    filter: decodeFilter(sp.get('filter')),
    today: dayParam(sp.get('today')),
    tzOffset: tzOffsetParam(sp.get('tz')),
    topLevel: sp.get('topLevel') === '1',
    sort: sortParam(sp, ISSUE_SORTS),
    page,
    pageSize,
  });

  return NextResponse.json(result);
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const project = await accessibleProject(params.id, user.team?.id ?? null, user.id);
  if (!project) return notFound();

  // Un alta hecha sin conexión puede llegar dos veces (lib/offline-idempotency.ts).
  return withIdempotency(req, realUserId(user), async () => {
    const body: unknown = await req.json().catch(() => null);
    const parsed = issueCreateSchema.safeParse(body);
    if (!parsed.success) return invalidBody(parsed.error);

    const invalid = await validateIssueRefs(project, parsed.data, { ownerId: user.id });
    if (invalid) return trackError(400, invalid);

    // Plantilla del mismo team (no un formulario): sus sub-issues se crean con el issue.
    const { templateId, copySubIssuesOf, ...payload } = parsed.data;
    const template = templateId ? await getTemplate(templateId) : undefined;
    if (templateId && (!template || template.project_id !== project.id || isFormTemplate(template))) return trackError(400, 'invalid_template');

    // "Make a copy…" con sub-issues: el original tiene que ser un issue que la persona ve.
    const copyFrom = copySubIssuesOf ? await getIssue(copySubIssuesOf) : undefined;
    if (copySubIssuesOf && (!copyFrom || !(await accessibleProject(copyFrom.project_id, user.team?.id ?? null, user.id)))) {
      return trackError(400, 'invalid_copy_source');
    }

    let issue = await createIssue(params.id, realUserId(user), payload, { source: 'app' });
    const subIssues = template
      ? await createTemplateSubIssues({ template, project, parent: issue, creatorId: realUserId(user), ownerId: user.id })
      : [];
    if (copyFrom) subIssues.push(...(await copySubIssues({ sourceId: copyFrom.id, project, parent: issue, creatorId: realUserId(user), ownerId: user.id })));
    if (subIssues.length) issue = (await getIssue(issue.id)) ?? issue;
    after(async () => {
      for (const created of [issue, ...subIssues]) {
        await emitEvent(user.id, 'issue.created', {
          issue: {
            id: created.id,
            identifier: created.identifier,
            title: created.title,
            priority: created.priority,
            status: created.status_name ?? null,
            assigneeId: created.assignee_id,
          },
          project: { id: project.id, name: project.name },
        }, { audience: trackEventAudience(project) });
      }
    });
    return NextResponse.json(issue, { status: 201 });
  });
}
