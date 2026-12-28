import { NextRequest, NextResponse } from 'next/server';
import { issueAccess } from '@/lib/track-triage-http';
import { flowRunScope, runChatViewer } from '@/lib/flow-run-access';
import { listIssueRuns } from '@/lib/flow-run-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Corridas de flows sobre el issue (⌘K › Run flow… o un evento de issue),
 * para abrirlas como chat con su agente. Los invitados de Track no las ven;
 * cada corrida dice si quien mira puede ver lo que hizo (canOpen).
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await issueAccess((await props.params).id);
  if (!a.ok) return a.res;
  if (!(await flowRunScope(a.user))) return NextResponse.json({ runs: [] });
  return NextResponse.json({ runs: await listIssueRuns(a.user.id, a.issue.id, runChatViewer(a.user)) });
}
