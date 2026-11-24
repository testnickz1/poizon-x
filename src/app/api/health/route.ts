import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Диагностика: к какой базе подключён сервер и сколько занимает запрос. Защищено секретом вебхука. */
export async function GET(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || new URL(req.url).searchParams.get('key') !== secret) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  let host = '';
  try {
    host = new URL(process.env.SUPABASE_URL || '').host;
  } catch {
    host = 'invalid';
  }
  const times: number[] = [];
  let error: string | null = null;
  for (let i = 0; i < 3; i++) {
    const t = Date.now();
    const { error: e } = await db().from('settings').select('key').limit(1);
    times.push(Date.now() - t);
    if (e && !error) error = e.message.slice(0, 120);
  }
  return NextResponse.json({ ok: !error, supabaseHost: host, queryMs: times, error });
}
