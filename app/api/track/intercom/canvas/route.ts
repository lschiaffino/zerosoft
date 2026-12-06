import { NextRequest, NextResponse } from 'next/server';
import { handleIntercomCanvas } from '@/lib/track-intercom-app';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Canvas Kit de la app del Inbox de Intercom (initialize y submit), firmado con X-Body-Signature. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 500_000) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const id = req.nextUrl.searchParams.get('i') ?? '';
  const res = await handleIntercomCanvas(id, raw, req.headers.get('x-body-signature'));
  return NextResponse.json(res.body, { status: res.status });
}
