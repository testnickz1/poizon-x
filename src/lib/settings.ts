import { db } from './db';

export type Settings = {
  cny_rate: number;
  service_fee: number;
  referral_bonus: number;
  insurance_percent: number;
  delivery_methods: string;
  warehouse_address: string;
  topup_instructions: string;
};

export const DEFAULT_SETTINGS: Settings = {
  cny_rate: 13.5,
  service_fee: 800,
  referral_bonus: 300,
  insurance_percent: 0,
  delivery_methods: 'Авиа — 7–12 дней, Авто — 15–25 дней',
  warehouse_address: 'Адрес склада пока не задан. Напишите менеджеру.\n\nУкажите {CODE} в имени получателя.',
  topup_instructions: 'Подайте заявку на пополнение — менеджер пришлёт реквизиты.',
};

export async function getSettings(): Promise<Settings> {
  const { data } = await db().from('settings').select('key,value');
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of data ?? []) out[row.key] = row.value;
  const s = out as Settings;
  s.cny_rate = Number(s.cny_rate) || DEFAULT_SETTINGS.cny_rate;
  s.service_fee = Number(s.service_fee) || 0;
  s.referral_bonus = Number(s.referral_bonus) || 0;
  s.insurance_percent = Number(s.insurance_percent) || 0;
  return s;
}

export const methodsList = (s: Settings) =>
  s.delivery_methods.split(',').map((m) => m.trim()).filter(Boolean);

/** Подставляет код клиента; возвращает адрес и подсказку (часть после пустой строки). */
export function renderWarehouse(s: Settings, code: string) {
  const text = s.warehouse_address.split('{CODE}').join(code);
  const idx = text.search(/\r?\n\s*\r?\n/);
  if (idx === -1) return { address: text.trim(), hint: '' };
  return { address: text.slice(0, idx).trim(), hint: text.slice(idx).trim() };
}
