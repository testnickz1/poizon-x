import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { sendEmailCode } from '@/lib/emailVerify';
import { clientIp, rateLimited, TOO_MANY } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/** Повторная отправка кода активации. Ответ всегда одинаковый, чтобы нельзя было перебирать адреса. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  if (rateLimited(`resend:ip:${clientIp(req)}`, 10, 10 * 60_000) || rateLimited(`resend:email:${email}`, 3, 10 * 60_000)) {
    return NextResponse.json({ ok: false, error: TOO_MANY }, { status: 429 });
  }
  const { data } = await db().from('users').select('*').eq('email', email).maybeSingle();
  const user = data as User | null;
  if (user && user.activation_required && !user.email_verified_at) await sendEmailCode(user.id, email);
  return NextResponse.json({ ok: true });
}
