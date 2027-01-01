import { NextRequest } from 'next/server';
import { z } from 'zod';
import { getBranding, getLinkDefaults, saveBranding, saveLinkDefaults } from '@/lib/send/core';
import { parseBody, sendActor, sFail, sJson } from '@/lib/send/http';
import { safeBrandColor, safeHttpUrl } from '@/lib/send/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  brandName: z.string().trim().max(80),
  logoUrl: z.string().max(500),
  brandColor: z.string().max(7),
  siteUrl: z.string().max(500),
  /** Watermark en los links nuevos; sin el campo no cambia. */
  defaultWatermark: z.boolean().optional(),
});

export async function GET() {
  const a = await sendActor();
  if ('res' in a) return a.res;
  return sJson({ branding: await getBranding(a.actor.ws), defaults: await getLinkDefaults(a.actor.ws) });
}

/** PUT: marca del visor y valores de los links nuevos. Solo admins. */
export async function PUT(req: NextRequest) {
  const a = await sendActor();
  if ('res' in a) return a.res;
  if (!a.actor.admin) return sJson({ error: 'forbidden' }, 403);
  try {
    const b = await parseBody(req, schema);
    // El visor solo carga imágenes por https (CSP): un logo http no se vería.
    if (b.logoUrl.trim() && !/^https:\/\//i.test(b.logoUrl.trim())) return sJson({ error: 'logo_https' }, 400);
    const branding = { brandName: b.brandName, logoUrl: safeHttpUrl(b.logoUrl), brandColor: safeBrandColor(b.brandColor), siteUrl: safeHttpUrl(b.siteUrl) };
    await saveBranding(a.actor.ws, branding);
    if (b.defaultWatermark !== undefined) await saveLinkDefaults(a.actor.ws, { watermark: b.defaultWatermark });
    return sJson({ branding, defaults: await getLinkDefaults(a.actor.ws) });
  } catch (err) {
    return sFail(err);
  }
}
