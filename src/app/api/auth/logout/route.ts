import { NextResponse } from 'next/server';
import { clearSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function POST() {
  clearSession();
  // Относительный адрес: за прокси (Caddy) req.url указывает на внутренний localhost:3000, и выход вёл на «localhost отказано в подключении»
  return new NextResponse(null, { status: 303, headers: { Location: '/login?out=1' } });
}