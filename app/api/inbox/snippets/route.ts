import { createSnippet, listSnippets } from '@/lib/inbox/core';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { snippetCreateSchema } from '@/lib/inbox/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return withOwnerWs(async (owner, { ws }) => iJson({ snippets: await listSnippets(owner, ws) }));
}

export async function POST(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    const body = await parseBody(req, snippetCreateSchema);
    return iJson({ snippet: await createSnippet(owner, body, ws) }, 201);
  });
}
