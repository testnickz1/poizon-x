export const money = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n ?? 0)) + ' ₽';

export const cny = (n: number | string | null | undefined) =>
  '¥' + new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n ?? 0));

export const kg = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(Number(n ?? 0)) + ' кг';

export const dateRu = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow' }) : '—';

export const dateTimeRu = (d: string | Date | null | undefined) =>
  d
    ? new Date(d).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Moscow',
      })
    : '—';

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

export const ORDER_STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: 'На проверке', tone: 'warn' },
  priced: { label: 'Ожидает оплаты', tone: 'warn' },
  paid: { label: 'Оплачен', tone: 'ok' },
  purchased: { label: 'Выкуплен', tone: 'ok' },
  to_warehouse: { label: 'Едет на склад', tone: 'neutral' },
  at_warehouse: { label: 'На складе', tone: 'ok' },
  cancelled: { label: 'Отменён', tone: 'bad' },
};
export const ORDER_FLOW = ['new', 'priced', 'paid', 'purchased', 'to_warehouse', 'at_warehouse'];

export const PARCEL_STATUS: Record<string, { label: string; tone: Tone }> = {
  incoming: { label: 'Едет на склад', tone: 'neutral' },
  in_stock: { label: 'На складе', tone: 'ok' },
  in_shipment: { label: 'В отправлении', tone: 'warn' },
  shipped: { label: 'Отправлен', tone: 'ok' },
};

export const SHIPMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  requested: { label: 'Расчёт стоимости', tone: 'warn' },
  priced: { label: 'Ожидает оплаты', tone: 'warn' },
  paid: { label: 'Оплачено, упаковываем', tone: 'ok' },
  sent: { label: 'Отправлено', tone: 'ok' },
  in_transit: { label: 'В пути', tone: 'neutral' },
  arrived: { label: 'Прибыло', tone: 'ok' },
  delivered: { label: 'Получено', tone: 'ok' },
  cancelled: { label: 'Отменено', tone: 'bad' },
};
export const SHIPMENT_FLOW = ['requested', 'priced', 'paid', 'sent', 'in_transit', 'arrived', 'delivered'];

export const TOPUP_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Ожидает', tone: 'warn' },
  confirmed: { label: 'Зачислено', tone: 'ok' },
  rejected: { label: 'Отклонено', tone: 'bad' },
};

export const TX_KIND: Record<string, string> = {
  subscription: 'Подписка',
  topup: 'Пополнение',
  order: 'Оплата заказа',
  shipment: 'Оплата отправления',
  cashback: 'Кешбэк',
  referral: 'Реферальный бонус',
  bonus: 'Бонус из кейса',
  refund: 'Возврат',
  adjust: 'Корректировка',
};

export const ROLE_LABEL: Record<string, string> = { client: 'Клиент', manager: 'Менеджер', admin: 'Админ' };

export const TOPUP_METHODS = ['СБП', 'Перевод на карту', 'Другое'];

export const ACTIVE_ORDER_STATUSES = ['new', 'priced', 'paid', 'purchased', 'to_warehouse'];
export const ACTIVE_SHIPMENT_STATUSES = ['requested', 'priced', 'paid', 'sent', 'in_transit', 'arrived'];

export const PLATFORMS: Record<string, string> = {
  taobao: 'Taobao',
  tmall: 'Tmall',
  '1688': '1688',
  weidian: 'Weidian',
  pinduoduo: 'Pinduoduo',
  jd: 'JD',
  poizon: 'Poizon',
  other: 'Другая',
};

/**
 * Определяет площадку по URL.
 * Точка расширения: сюда позже добавится автопарсинг товара через платный API.
 */
export function platformFromUrl(url: string): string {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  const has = (...parts: string[]) => parts.some((p) => host === p || host.endsWith('.' + p));
  if (has('tmall.com', 'tmall.hk')) return 'tmall';
  if (has('taobao.com', 'tb.cn')) return 'taobao';
  if (has('1688.com')) return '1688';
  if (has('weidian.com', 'koudai.com')) return 'weidian';
  if (has('pinduoduo.com', 'yangkeduo.com', 'pdd.com')) return 'pinduoduo';
  if (has('jd.com', '3.cn')) return 'jd';
  if (has('poizon.com', 'dewu.com')) return 'poizon';
  return 'other';
}
