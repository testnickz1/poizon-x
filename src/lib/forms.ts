import { redirect } from 'next/navigation';

export const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

export const num = (fd: FormData, key: string) => {
  const v = Number(String(fd.get(key) ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? v : NaN;
};

/** Редирект обратно на страницу с текстом ошибки в ?error= */
export function fail(path: string, message: string): never {
  const sep = path.includes('?') ? '&' : '?';
  redirect(`${path}${sep}error=${encodeURIComponent(message)}`);
}

/** Разрешает только внутренние пути для ?next= */
export const safeNext = (next: string | null | undefined, fallback: string) =>
  next && next.startsWith('/') && !next.startsWith('//') ? next : fallback;

/** Редирект обратно на страницу с сообщением об успехе в ?ok= */
export function done(path: string, message: string): never {
  const sep = path.includes('?') ? '&' : '?';
  redirect(`${path}${sep}ok=${encodeURIComponent(message)}`);
}