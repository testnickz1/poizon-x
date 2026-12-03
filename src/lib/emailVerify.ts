// Подтверждение почты кодом из письма: 6 цифр, действует 15 минут, 5 попыток. В базе хранится только хеш кода.
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { db } from './db';
import { BRAND } from './config';
import { mailEnabled, sendMail } from './mail';

const TTL_MIN = 15;
const MAX_ATTEMPTS = 5;

const hash = (userId: string, email: string, code: string) =>
  createHash('sha256').update(`${process.env.SESSION_SECRET}:${userId}:${email}:${code}`).digest('hex');

/** Отправляет новый код (старые коды этого пользователя удаляются). true — письмо ушло. */
export async function sendEmailCode(userId: string, email: string): Promise<boolean> {
  if (!mailEnabled()) return false;
  const code = String(randomInt(100000, 1000000));
  await db().from('email_codes').delete().eq('user_id', userId);
  const { error } = await db().from('email_codes').insert({
    user_id: userId,
    email,
    code_hash: hash(userId, email, code),
    expires_at: new Date(Date.now() + TTL_MIN * 60_000).toISOString(),
  });
  if (error) {
    console.error('email_codes insert failed', error);
    return false;
  }
  const text = `Ваш код подтверждения почты в ${BRAND}: ${code}\n\nКод действует ${TTL_MIN} минут. Если вы не запрашивали код, просто проигнорируйте это письмо.`;
  const html =
    `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;background:#061317;color:#fff;border-radius:16px">` +
    `<h2 style="margin:0 0 12px;color:#21d4d0">${BRAND}</h2>` +
    `<p style="margin:0 0 16px">Код подтверждения почты:</p>` +
    `<div style="font-size:34px;letter-spacing:8px;font-weight:700;background:#0c1f25;border-radius:12px;padding:14px;text-align:center">${code}</div>` +
    `<p style="margin:16px 0 0;color:#9bb;font-size:13px">Код действует ${TTL_MIN} минут. Если вы не запрашивали код, проигнорируйте письмо.</p></div>`;
  return sendMail(email, `Код подтверждения ${BRAND}: ${code}`, text, html);
}

export type CheckResult = { ok: true } | { ok: false; error: string };

/** Проверяет код. При успехе привязывает почту к аккаунту, помечает её подтверждённой и снимает требование активации. */
export async function checkEmailCode(userId: string, email: string, input: string): Promise<CheckResult> {
  const code = input.replace(/\D/g, '').slice(0, 6);
  if (code.length !== 6) return { ok: false, error: 'Введите 6 цифр из письма' };
  const { data: row } = await db()
    .from('email_codes')
    .select('*')
    .eq('user_id', userId)
    .eq('email', email)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!row) return { ok: false, error: 'Код не найден. Запросите новый' };
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db().from('email_codes').delete().eq('id', row.id);
    return { ok: false, error: 'Код устарел. Запросите новый' };
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    await db().from('email_codes').delete().eq('id', row.id);
    return { ok: false, error: 'Слишком много попыток. Запросите новый код' };
  }
  const a = Buffer.from(hash(userId, email, code));
  const b = Buffer.from(String(row.code_hash));
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await db().from('email_codes').update({ attempts: row.attempts + 1 }).eq('id', row.id);
    return { ok: false, error: 'Неверный код' };
  }
  const { error } = await db()
    .from('users')
    .update({ email, email_verified_at: new Date().toISOString(), activation_required: false })
    .eq('id', userId);
  if (error) return { ok: false, error: error.code === '23505' ? 'Эта почта уже привязана к другому аккаунту' : 'Не удалось подтвердить почту' };
  await db().from('email_codes').delete().eq('user_id', userId);
  return { ok: true };
}
