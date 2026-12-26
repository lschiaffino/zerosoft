'use client';

/**
 * "Convert to project" (lib/track-issue-to-project): la usan la página del
 * issue y las listas desde el menú del issue y ⌘K. Devuelve el project creado.
 */
export type ConvertCallResult = { ok: true; plan: { id: string; name: string }; moved: number } | { ok: false; error: string };

export async function requestConvertToProject(issueId: string): Promise<ConvertCallResult> {
  const res = await fetch(`/api/track/issues/${issueId}/convert-to-project`, { method: 'POST' }).catch(() => null);
  if (!res) return { ok: false, error: 'network' };
  const body = (await res.json().catch(() => null)) as { plan?: { id: string; name: string }; moved?: number; error?: string } | null;
  if (!res.ok || !body?.plan) return { ok: false, error: body?.error ?? 'error' };
  return { ok: true, plan: body.plan, moved: body.moved ?? 0 };
}
