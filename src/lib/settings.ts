import { db } from './db';

export type Settings = {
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
  cny_rate: 13.5,
  service_fee: 800,
  referral_bonus: 300,
  referral_percent: 2,
  referral_months: 0,
  manager_max_discount_pct: 10,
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
  s.referral_percent = Number(s.referral_percent) || 0;
  s.referral_months = Math.max(0, Math.floor(Number(s.referral_months) || 0));
  const md = Number(s.manager_max_discount_pct);
  s.manager_max_discount_pct = Number.isFinite(md) ? Math.min(100, Math.max(0, md)) : DEFAULT_SETTINGS.manager_max_discount_pct;
  s.insurance_percent = Number(s.insurance_percent) || 0;
  return s;
}

export const methodsList = (s: Settings) =>
  s.delivery_methods.split(',').map((m) => m.trim()).filter(Boolean);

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
