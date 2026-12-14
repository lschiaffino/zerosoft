import { NextRequest, NextResponse } from 'next/server';
import { isWorkspaceAdmin, realUserId } from '@/lib/session';
import { limitByIp } from '@/lib/rate-limit';
import { requestLocale } from '@/lib/request-locale';
import { createImportJob, jobView, listImportJobs, updateImportJob, type ImportApp } from '@/lib/import-jobs';
import { runImportJob } from '@/lib/import-runner';
import { importCreateSchema, importError, importUser, importZodCode, viewFor } from '@/lib/import-http';
import { isImportBlobUrl, localZipRef, storedZipRef } from '@/lib/docs-notion-import';
import { isFileUrlPath } from '@/lib/files/url';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { canCreateDocPage } from '@/lib/docs-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const APPS: ImportApp[] = ['track', 'cal', 'docs'];

/** Nombre de la fuente en el audit log de Track (marcas: no se traducen). */
const IMPORT_SOURCE_LABEL: Record<string, string> = {
  linear: 'Linear',
  linear_csv: 'Linear (CSV)',
  jira: 'Jira',
  jira_csv: 'Jira (CSV)',
  github: 'GitHub',
  asana: 'Asana',
  shortcut: 'Shortcut',
  csv: 'CSV',
};

/** Últimos imports de la app en el workspace (para retomar uno en curso). */
export async function GET(req: NextRequest) {
  const app = req.nextUrl.searchParams.get('app') as ImportApp;
  if (!APPS.includes(app)) return importError(400, 'invalid_input');
  const user = await importUser(app);
  if (user instanceof NextResponse) return user;
  // Un miembro ve solo sus imports; los links del informe, solo a páginas que puede abrir.
  const jobs = await listImportJobs(user.id, app, 10, isWorkspaceAdmin(user) ? null : realUserId(user));
  const out = [];
  for (const j of jobs) out.push(await viewFor(user, j));
  return NextResponse.json({ jobs: out });
}

/**
 * Crea un import y corre el primer tramo de la lectura (una fuente chica ya
 * vuelve con la vista previa). El token de la fuente se guarda cifrado solo
 * hasta terminar de leerla.
 */
export async function POST(req: NextRequest) {
  const limited = await limitByIp(req, 'import-jobs', 30, 600);
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { app?: ImportApp; source?: string } | null;
  if (!body || !APPS.includes(body.app as ImportApp)) return importError(400, 'invalid_input');
  const user = await importUser(body.app as ImportApp, typeof body.source === 'string' ? body.source : '');
  if (user instanceof NextResponse) return user;

  const parsed = importCreateSchema.safeParse(body);
  if (!parsed.success) return importError(400, importZodCode(parsed.error));
  const input = parsed.data;
  const base = {
    workspaceId: user.id,
    teamId: user.team?.id ?? null,
    userId: realUserId(user),
    app: input.app,
    source: input.source,
    locale: requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')),
  };

  let job;
  if (input.app === 'track') {
    if (input.target !== 'new') {
      const project = await getProject(input.target);
      if (!project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) return importError(404, 'project_not_found');
    }
    if (input.source === 'linear') {
      job = await createImportJob({ ...base, secret: input.token, options: { target: input.target } });
    } else if (input.source === 'github') {
      job = await createImportJob({ ...base, secret: input.token, options: { target: input.target, repo: input.repo } });
    } else if (input.source === 'jira') {
      // Basic auth de Jira: el secreto es "email:token" (cifrado como los demás).
      job = await createImportJob({
        ...base,
        secret: `${input.email}:${input.token}`,
        options: { target: input.target, site: input.site, query: input.query },
      });
    } else if (input.source === 'asana') {
      job = await createImportJob({ ...base, secret: input.token, options: { target: input.target, project: input.project } });
    } else if (input.source === 'shortcut') {
      job = await createImportJob({ ...base, secret: input.token, options: { target: input.target, query: input.query ?? '' } });
    } else {
      job = await createImportJob({
        ...base,
        payload: input.csv,
        options: { target: input.target, mapping: input.mapping, projectName: input.projectName ?? '' },
      });
    }
  } else if (input.app === 'cal') {
    job = await createImportJob({ ...base, secret: input.token, options: { includeBookings: input.includeBookings === true } });
  } else {
    // Destino: el workspace o un teamspace donde la persona puede crear páginas (privado incluido si es miembro).
    const teamspaceId = input.teamspace_id ?? null;
    if (!(await canCreateDocPage(user, { teamspace_id: teamspaceId }))) return importError(403, 'forbidden');
    const options = { teamspace_id: teamspaceId };
    if (input.source === 'notion_api') {
      // Un solo import de Notion por API a la vez en el workspace (cada uno pide bloques a 3 por segundo).
      const open = (await listImportJobs(user.id, 'docs', 20)).find((j) => j.source === 'notion_api' && ['fetching', 'preview', 'importing'].includes(j.status));
      if (open) return importError(409, 'import_running');
      job = await createImportJob({ ...base, secret: input.token, options });
    } else if (input.blobUrl && isFileUrlPath(input.blobUrl)) {
      // El zip subido directo y privado (/api/files): tiene que ser de este workspace y de una importación.
      const { ownedFileRow } = await import('@/lib/files/store');
      const row = await ownedFileRow(input.blobUrl, { workspaceId: user.id });
      if (!row || row.folder !== 'imports' || row.access !== 'internal') return importError(400, 'invalid_upload');
      job = await createImportJob({ ...base, payload: storedZipRef(row.id), options });
    } else if (input.blobUrl) {
      if (!isImportBlobUrl(input.blobUrl)) return importError(400, 'invalid_upload');
      job = await createImportJob({ ...base, payload: `blob:${input.blobUrl}`, options });
    } else if (input.size) {
      // Sin Blob en Vercel no hay disco donde juntar las partes.
      if (process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN) return importError(503, 'storage_unavailable');
      job = await createImportJob({ ...base, status: 'uploading', options: { size: input.size, ...options } });
      await updateImportJob(job.id, { payload: localZipRef(job.id) });
      return NextResponse.json({ job: jobView(job) }, { status: 201 });
    } else {
      return importError(400, 'invalid_input');
    }
  }

  if (input.app === 'track') {
    // Audit log de Track: quién empezó un import y desde dónde (los issues no dejan una entrada cada uno).
    const { recordAudit } = await import('@/lib/track-audit');
    const { trackWorkspaceId } = await import('@/lib/track-labels');
    await recordAudit({
      workspaceId: trackWorkspaceId(user.team?.id ?? null, user.id),
      actorId: realUserId(user),
      via: 'import',
      action: 'import.started',
      entityType: 'import',
      entityId: job.id,
      entityLabel: IMPORT_SOURCE_LABEL[input.source] ?? input.source,
      projectId: input.target !== 'new' ? input.target : null,
      data: { source: input.source },
    });
  }

  const view = await runImportJob(job.id, 8_000);
  return NextResponse.json({ job: await viewFor(user, view) }, { status: 201 });
}
