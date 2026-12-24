import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { getTrackUserPrefs, setTrackUserPrefs } from '@/lib/track-user-prefs';
import { invalidBody, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const prefsSchema = z
  .object({
    assignNewToMe: z.boolean(),
    branchCopyStart: z.boolean(),
    branchCopyAssign: z.boolean(),
    startAssignsMe: z.boolean(),
  })
  .partial()
  .strict();

/**
 * Preferencias de Track de la persona logueada (como Preferences › Automations
 * and workflows de Linear) y su id (`meId`, para que el composer la asigne).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  return NextResponse.json({ prefs: await getTrackUserPrefs(me), meId: me });
}

/** Cambia las preferencias que vienen ({ assignNewToMe, branchCopyStart, branchCopyAssign, startAssignsMe }). */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const me = realUserId(user);
  return NextResponse.json({ prefs: await setTrackUserPrefs(me, parsed.data), meId: me });
}
