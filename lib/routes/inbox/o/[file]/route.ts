import { recordOpen, isOpenToken } from '@/lib/inbox/read-receipts';
import { clientIp, hashedIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GIF transparente 1×1.
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** Cargas que cuenta una IP por minuto; pasado eso, responde igual pero no guarda nada. */
const PER_IP_PER_MINUTE = 60;

/**
 * Pixel de la confirmación de lectura de Inbox: /api/inbox/o/<token>.gif (lib/inbox/read-receipts.ts). Público a
 * propósito (lo carga el cliente de correo de quien recibe). Siempre devuelve el mismo GIF, exista o no el token, sin
 * nada de la persona ni del workspace, y sin cache para que cada apertura llegue.
 */
export async function GET(req: Request, props: { params: Promise<{ file: string }> }) {
  const { file } = await props.params;
  const token = file.replace(/\.gif$/i, '');
  if (isOpenToken(token)) {
    const ip = clientIp(req);
    const ipHash = ip && ip !== 'unknown' ? hashedIp(ip) : '';
    let limited = false;
    if (process.env.RATE_LIMIT_DISABLED !== 'true') {
      limited = !(await rateLimit(`inbox-open:${ipHash || 'unknown'}`, PER_IP_PER_MINUTE, 60).catch(() => ({ ok: true }))).ok;
    }
    if (!limited) await recordOpen(token, { userAgent: req.headers.get('user-agent') ?? '', ipHash }).catch(() => null);
  }
  return new Response(new Uint8Array(PIXEL), {
    headers: {
      'content-type': 'image/gif',
      'content-length': String(PIXEL.length),
      'cache-control': 'no-store, no-cache, must-revalidate, max-age=0',
      pragma: 'no-cache',
      expires: '0',
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'cross-origin',
    },
  });
}
