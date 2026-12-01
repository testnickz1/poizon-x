import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { hashPassword, isEmail, findReferrer } from '@/lib/auth';
import { createSession } from '@/lib/session';
import { verifyInitData } from '@/lib/telegram';
import { notify, notifyStaff } from '@/lib/notify';
import { grantWelcomeOnRegister } from '@/lib/cases';
import { clientCode } from '@/lib/config';
import { clientIp, rateLimited, TOO_MANY } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  // Не больше 10 регистраций в час с одного IP: защита от массового создания аккаунтов и перебора адресов
  if (rateLimited(`register:ip:${clientIp(req)}`, 10, 60 * 60_000)) return bad(TOO_MANY, 429);
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? '').trim().slice(0, 100);
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 254);
  const password = String(body.password ?? '').slice(0, 200);

  if (!name) return bad('Введите имя');
  if (!isEmail(email)) return bad('Некорректная почта');
  if (password.length < 8) return bad('Пароль — не короче 8 символов');

  const { data: dup } = await db().from('users').select('id').eq('email', email).maybeSingle();
  if (dup) return bad('Эта почта уже зарегистрирована. Войдите.', 409);

  let tgId: number | null = null;
  let tgUsername: string | null = null;
  const init = verifyInitData(body.initData);
  if (init) {
    const { data: taken } = await db().from('users').select('id').eq('telegram_id', init.user.id).maybeSingle();
    if (taken) return bad('Этот Telegram уже привязан к аккаунту. Войдите через Telegram.', 409);
    tgId = init.user.id;
    tgUsername = init.user.username ?? null;
  }

  const referredBy = await findReferrer(body.ref || init?.startParam);
  const { data: created, error } = await db()
    .from('users')
    .insert({
      name,
      email,
      password_hash: await hashPassword(password),
      telegram_id: tgId,
      telegram_username: tgUsername,
      referred_by: referredBy,
    })
    .select('*')
    .single();
  if (error || !created) return bad('Не удалось создать аккаунт', 500);

  const u = created as User;
  await createSession(u.id);
  await notifyStaff(`👤 Новый клиент ${clientCode(u.client_no)} · ${u.name}`, `/admin/users/${u.id}`, 'Открыть клиента');
  // Welcome Case: один на пользователя (повторная выдача по тому же источнику ничего не делает). Сбой не мешает регистрации.
  if (await grantWelcomeOnRegister(u.id)) {
    await notify(u.id, '🎁 Вам доступен подарок: Welcome Case! Откройте его в приложении.', '/cases');
  }
  return NextResponse.json({ ok: true });
}