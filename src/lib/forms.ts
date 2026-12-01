import { redirect } from 'next/navigation';

/** Строка из формы без пробелов по краям, не длиннее 2000 символов (защита от гигантских значений). */
export const str = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim().slice(0, 2000);

export const num = (fd: FormData, key: string) => {
  const v = Number(String(fd.get(key) ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? v : NaN;
};

/** Редирект обратно на страницу с текстом ошибки в ?error= */
export function fail(path: string, message: string): never {
  const sep = path.includes('?') ? '&' : '?';
  redirect(`${path}${sep}error=${encodeURIComponent(message)}`);
}

/** Разрешает только внутренние пути для ?next= (без //, обратных слэшей и управляющих символов: браузер превращает `\` в `/`) */
export const safeNext = (next: string | null | undefined, fallback: string) =>
  next && next.startsWith('/') && !next.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(next) ? next : fallback;

/** Редирект обратно на страницу с сообщением об успехе в ?ok= */
export function done(path: string, message: string): never {
  const sep = path.includes('?') ? '&' : '?';
  redirect(`${path}${sep}ok=${encodeURIComponent(message)}`);
}