import { db } from './db';

export type Settings = {
  px_factor: number;
  px_margin: number;
  px_purchase: number;
  px_handling: number;
  px_insurance: number;
  px_cover: boolean;
  cny_rate: number;
  service_fee: number;
  referral_bonus: number; // бонус другу за первый выкупленный заказ, ₽
  referral_percent: number; // % пригласившему с каждого выкупленного заказа друга
  referral_months: number; // сколько месяцев после регистрации друга действует процент (0 — без ограничения)
  manager_max_discount_pct: number; // максимальная ручная скидка менеджера в % от суммы расчёта (для админа не действует)
  insurance_percent: number;
  delivery_methods: string;
  warehouse_address: string;
  topup_instructions: string;
};

export const DEFAULT_SETTINGS: Settings = {
  px_factor: 1.3,
  px_margin: 0,
  px_purchase: 0,
  px_handling: 0,
  px_insurance: 4.5,
  px_cover: true,
  cny_rate: 13.5,
  service_fee: 700,
  referral_bonus: 300,
  referral_percent: 2,
  referral_months: 0,
  manager_max_discount_pct: 10,
  insurance_percent: 4.5,
  delivery_methods: 'Авиа — 7–12 дней, Авто — 15–25 дней',
  warehouse_address: 'Адрес склада пока не задан. Напишите менеджеру.\n\nУкажите {CODE} в имени получателя.',
  topup_instructions: 'Подайте заявку на пополнение — менеджер пришлёт реквизиты.',
};

export async function getSettings(): Promise<Settings> {
  const { data, error } = await db().from('settings').select('key,value');
  if (error) throw error;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of data ?? []) out[row.key] = row.value;
  const s = out as Settings;
  s.cny_rate = Number(s.cny_rate);
  if (!(s.cny_rate > 0) || !Number.isFinite(s.cny_rate)) throw Error('Курс не задан');
  s.service_fee = Number(s.service_fee) || 0;
  s.referral_bonus = Number(s.referral_bonus) || 0;
  s.referral_percent = Number(s.referral_percent) || 0;
  s.referral_months = Math.max(0, Math.floor(Number(s.referral_months) || 0));
  const md = Number(s.manager_max_discount_pct);
  s.manager_max_discount_pct = Number.isFinite(md) ? Math.min(100, Math.max(0, md)) : DEFAULT_SETTINGS.manager_max_discount_pct;
  s.insurance_percent = Number(s.insurance_percent) || 0;
  return s;
}

export const methodsList = (s: Settings) =>
  s.delivery_methods
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

export type DeliveryMethod = {
  id: string | null;
  name: string;
  days: string | null;
  description: string | null;
  per_kg: number;
  min_cost: number;
};

/**
 * Виды доставки для клиента: активные тарифы из админки.
 * Пока тарифов нет, берётся старый текстовый список из настроек.
 */
export async function getDeliveryMethods(settings?: Settings): Promise<DeliveryMethod[]> {
  const { data } = await db()
    .from('delivery_tariffs')
    .select('id,name,days,description,per_kg,min_cost')
    .eq('client_rub', true)
    .eq('active', true)
    .order('sort')
    .order('name');
  if (data && data.length > 0) {
    return data.map((t) => ({
      id: t.id,
      name: t.name,
      days: t.days ?? null,
      description: t.description ?? null,
      per_kg: Number(t.per_kg),
      min_cost: Number(t.min_cost),
    }));
  }
  // Старый текстовый список — только пока в админке вообще нет видов доставки. Если админ создал виды и выключил их, клиенту ничего не навязываем.
  const { count } = await db().from('delivery_tariffs').select('id', { count: 'exact', head: true });
  if ((count ?? 0) > 0) return [];
  const s = settings ?? (await getSettings());
  return methodsList(s).map((name) => ({ id: null, name, days: null, description: null, per_kg: 0, min_cost: 0 }));
}

/** Подставляет код клиента; возвращает адрес и подсказку (часть после пустой строки). */
export function renderWarehouse(s: Settings, code: string) {
  const text = s.warehouse_address.split('{CODE}').join(code);
  const idx = text.search(/\r?\n\s*\r?\n/);
  if (idx === -1) return { address: text.trim(), hint: '' };
  return { address: text.slice(0, idx).trim(), hint: text.slice(idx).trim() };
}
