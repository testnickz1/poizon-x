// Простое ограничение частоты запросов в памяти процесса (хватает для одного сервера под pm2).
// После перезапуска счётчики обнуляются: это защита от перебора паролей и массовых регистраций, а не строгая квота.

type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();

/** true — лимит превышен, запрос нужно отклонить. */
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k); // чистим устаревшие, чтобы память не росла
  }
  const b = buckets.get(key);
  if (!b || b.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return false;
  }
  b.count += 1;
  return b.count > max;
}

/** IP клиента. За Caddy заголовок X-Forwarded-For выставляет сам прокси. */
export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim() || 'unknown';
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export const TOO_MANY = 'Слишком много попыток. Подождите несколько минут и повторите.';
