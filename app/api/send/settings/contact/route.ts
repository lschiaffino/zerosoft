import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cleanContactCard, getContactCard, saveContactCard } from '@/lib/send/contact-card';
import { parseBody, sendActor, sFail, sJson } from '@/lib/send/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  enabled: z.boolean(),
  tagline: z.string().max(200),
  phone: z.string().max(100),
  linkedinUrl: z.string().max(1000),
  showEmail: z.boolean(),
});

/** GET: la tarjeta de contacto de quien pide, en este workspace. */
export async function GET() {
  const a = await sendActor();
  if ('res' in a) return a.res;
  return sJson({ card: await getContactCard(a.actor.ws, a.actor.person) });
}

/** PUT: cada persona cambia solo la suya. */
export async function PUT(req: NextRequest) {
  const a = await sendActor();
  if ('res' in a) return a.res;
  try {
    const card = cleanContactCard(await parseBody(req, schema));
    await saveContactCard(a.actor.ws, a.actor.person, card);
    return sJson({ card });
  } catch (err) {
    return sFail(err);
  }
}
