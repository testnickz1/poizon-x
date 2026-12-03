import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { createSession } from '@/lib/session';
import { checkEmailCode } from '@/lib/emailVerify';
import { grantWelcomeOnRegister } from '@/lib/cases';
import { notify } from '@/lib/notify';
import { clientIp, rateLimited, TOO_MANY } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/** Активация аккаунта кодом из письма (для регистрации по почте вне Telegram). После успеха выдаётся сессия. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const code = String(body.code ?? '');
  if (rateLimited(`verify:ip:${clientIp(req)}`, 30, 10 * 60_000) || rateLimited(`verify:email:${email}`, 10, 10 * 60_000)) {
    return NextResponse.json({ ok: false, error: TOO_MANY }, { status: 429 });
  }
  const { data } = await db().from('users').select('*').eq('email', email).maybeSingle();
  const user = data as User | null;
  if (!user || !user.activation_required || user.email_verified_at) {
    return NextResponse.json({ ok: false, error: 'Неверный код' }, { status: 400 });
  }
  const r = await checkEmailCode(user.id, email, code);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  await createSession(user.id);
  if (await grantWelcomeOnRegister(user.id)) {
    await notify(user.id, '🎁 Вам доступен подарок: Welcome Case! Откройте его в приложении.', '/cases');
  }
  return NextResponse.json({ ok: true });
}
