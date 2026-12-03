// Общие помощники для JSON API (/api/me, /api/addresses): единый формат ответов и защита.
import { NextResponse } from 'next/server';
import { getUser } from './auth';
import type { User } from './db';
import { rateLimited, TOO_MANY } from './rateLimit';

export const ok = (data: Record<string, unknown> = {}, status = 200) => NextResponse.json({ ok: true, ...data }, { status });
export const err = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Пользователь по cookie сессии (JWT). Не вошёл — 401. Не больше 120 запросов в минуту на пользователя. */
export async function authed(): Promise<{ user: User } | { res: NextResponse }> {
  const user = await getUser();
  if (!user) return { res: err('Требуется вход: отправьте cookie сессии (сначала POST /api/auth/login)', 401) };
  if (rateLimited(`api:${user.id}`, 120, 60_000)) return { res: err(TOO_MANY, 429) };
  return { user };
}

export const NEED_JSON = 'Нужен заголовок Content-Type: application/json и тело в формате JSON';

/**
 * Тело запроса как объект. Принимаем только application/json: такой запрос с чужого сайта браузер сначала проверит
 * (CORS preflight) и заблокирует, поэтому cookie нельзя использовать для подделки запросов.
 */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return null;
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
