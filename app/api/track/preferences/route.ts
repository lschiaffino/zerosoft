import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { getTrackPrefsState, setTrackHomeView, setTrackUserPrefs } from '@/lib/track-user-prefs';
import { TRACK_HOME_VIEWS } from '@/lib/track-home';
import { invalidBody, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const prefsSchema = z
  .object({
    assignNewToMe: z.boolean(),
    branchCopyStart: z.boolean(),
    branchCopyAssign: z.boolean(),
    startAssignsMe: z.boolean(),
    homeView: z.enum(TRACK_HOME_VIEWS),
  })
  .partial()
  .strict();

/**
 * Preferencias de Track de la persona logueada (como Preferences › Automations
 * and workflows de Linear), su id (`meId`, para que el composer la asigne) y en
 * qué vista le abre Track (`homeView`, como "Default home view").
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  return NextResponse.json({ ...(await getTrackPrefsState(me)), meId: me });
}

/** Cambia las preferencias que vienen ({ assignNewToMe, branchCopyStart, branchCopyAssign, startAssignsMe, homeView }). */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const me = realUserId(user);
  const { homeView, ...flags } = parsed.data;
  // Solo se escribe lo que vino: guardar la vista de entrada no toca las casillas, ni al revés.
  if (Object.keys(flags).length) await setTrackUserPrefs(me, flags);
  if (homeView) await setTrackHomeView(me, homeView);
  return NextResponse.json({ ...(await getTrackPrefsState(me)), meId: me });
}
