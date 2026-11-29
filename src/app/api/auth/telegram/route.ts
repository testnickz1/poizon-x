import { NextResponse } from 'next/server';
import { db, User } from '@/lib/db';
import { verifyInitData, tgName } from '@/lib/telegram';
import { createSession } from '@/lib/session';
import { getUser, findReferrer } from '@/lib/auth';
import { notifyStaff } from '@/lib/notify';
import { clientCode } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const init = verifyInitData(body.initData);
  if (!init) return NextResponse.json({ ok: false, error: 'Не удалось проверить Telegram. Откройте приложение из бота.' }, { status: 401 });

  const tg = init.user;
  const { data: existing } = await db().from('users').select('*').eq('telegram_id', tg.id).maybeSingle();

  if (existing) {
    await db().from('users').update({ telegram_username: tg.username ?? null }).eq('id', existing.id);
    await createSession(existing.id);
    return NextResponse.json({ ok: true });
  }

  // Вошёл по почте — привязываем Telegram к текущему аккаунту
  const current = await getUser();
  if (current) {
    await db().from('users').update({ telegram_id: tg.id, telegram_username: tg.username ?? null }).eq('id', current.id);
    return NextResponse.json({ ok: true, linked: true });
  }

  if (body.onlyExisting) return NextResponse.json({ ok: false, exists: false });

  const referredBy = await findReferrer(body.ref || init.startParam);
  const { data: created, error } = await db()
    .from('users')
    .insert({
      name: tgName(tg),
      telegram_id: tg.id,
      telegram_username: tg.username ?? null,
      referred_by: referredBy,
    })
    .select('*')
    .single();
  if (error || !created) return NextResponse.json({ ok: false, error: 'Не удалось создать аккаунт' }, { status: 500 });
  const u = created as User;
  await createSession(u.id);
  await notifyStaff(`👤 Новый клиент ${clientCode(u.client_no)} · ${u.name}`, `/admin/users/${u.id}`, 'Открыть клиента');
  return NextResponse.json({ ok: true, created: true });
}