// Бренд и ссылки задаются через env — менять код не нужно.
export const BRAND = process.env.NEXT_PUBLIC_BRAND_NAME || 'POIZON X';
export const PREFIX = process.env.NEXT_PUBLIC_CLIENT_PREFIX || 'PX';
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '');
export const CHANNEL = process.env.NEXT_PUBLIC_CHANNEL || '';
export const MANAGER = process.env.NEXT_PUBLIC_MANAGER || '';
/** Кнопка «Поддержка» — это и есть менеджер (одна ссылка NEXT_PUBLIC_MANAGER). */
export const SUPPORT_LINK = MANAGER;
export const BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || '';

export const clientCode = (no: number | string) => `${PREFIX}-${no}`;

/** Принимает «PX-100001», «px100001» или «100001» → 100001 */
export function parseClientCode(input: string): number | null {
  const digits = input.replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}
