import { createHmac, timingSafeEqual } from 'crypto';

export type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };
export type TgInit = { user: TgUser; startParam: string | null };

/**
 * Проверка Telegram WebApp initData по документации:
 * secret = HMAC_SHA256(key="WebAppData", msg=bot_token); hash = HMAC_SHA256(secret, data_check_string).
 */
export function verifyInitData(initData: string | undefined | null): TgInit | null {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!initData || !token) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const pairs: string[] = [];
  params.forEach((v, k) => pairs.push(k + '=' + v));
  const dcs = pairs.sort().join(String.fromCharCode(10));
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = createHmac('sha256', secret).update(dcs).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== calc.length || !timingSafeEqual(given, calc)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;
  try {
    const user = JSON.parse(params.get('user') || '') as TgUser;
    if (!user || !user.id) return null;
    return { user, startParam: params.get('start_param') };
  } catch {
    return null;
  }
}

export async function tgApi(method: string, body: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN не задан');
  const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  return res.json();
}

export const tgName = (u: TgUser) =>
  [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Клиент';
