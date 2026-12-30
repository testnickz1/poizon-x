'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { round2 } from '@/lib/commission';
import { fail, num, safeNext, str } from '@/lib/forms';
import { notifyStaff } from '@/lib/notify';
import { clientCode } from '@/lib/config';
import { platformFromUrl, money, TOPUP_METHODS } from '@/lib/format';
import { positions } from '@/lib/positions';
import { pricing, calculate, readOptions } from '@/lib/quotes';
import { getDeliveryMethods } from '@/lib/settings';
import { serviceAvailable } from '@/lib/extras';
import { rateLimited } from '@/lib/rateLimit';
import { getCasesMode, getRequireTelegram, releasePerks } from '@/lib/cases';

/* ---------------- Заказы ---------------- */

export async function createOrder(fd: FormData) {
  const u = await requireUser();
  // Защита от заваливания менеджеров заказами: не больше 30 в час с одного аккаунта
  if (rateLimited(`order:${u.id}`, 30, 3_600_000)) fail('/orders/new', 'Слишком много заказов за час. Попробуйте позже');
  const url = str(fd, 'url');
  const qty = num(fd, 'qty');
  const price = num(fd, 'price_cny');
  if (!/^https:\/\/\S+$/i.test(url)) fail('/orders/new', 'Ссылка должна начинаться с https://');
  if (!Number.isSafeInteger(qty) || qty < 1) fail('/orders/new', 'Количество — не меньше 1');
  if (!Number.isFinite(price) || price <= 0 || price > 999999999 || round2(price) !== price)
    fail('/orders/new', 'Укажите стоимость товара за 1 шт.');

  const currency = str(fd, 'currency') === 'RUB' ? 'RUB' : 'CNY';
  const input = {
    priceCny: price,
    qty,
    currency,
    category: str(fd, 'category'),
    tariffId: str(fd, 'tariffId'),
    weightKg: num(fd, 'weight'),
  } as const;
  const config = await pricing(u.id);
  if (!config.config.tariffs.some((t) => t.id === input.tariffId)) fail('/orders/new', 'Выберите тариф');
  const others = positions(fd);
  if (others.some((x) => !/^https:\/\/\S+$/i.test(x.url))) fail('/orders/new', 'Проверьте ссылки позиций');
  const selection = readOptions(fd);
  let result;
  try {
    result = calculate(config, input, true, config.s.px_handling, others, selection);
  } catch {
    fail('/orders/new', 'Проверьте цену, количество и вес');
  }
  const { data, error } = await db()
    .from('orders')
    .insert({
      user_id: u.id,
      url,
      platform: platformFromUrl(url),
      size: str(fd, 'size') || null,
      color: str(fd, 'color') || null,
      client_price_cny: currency === 'CNY' ? price : null,
      px_request: {
        ...input,
        others,
        selection: { ...selection, services: result.lines.map((l) => l.id) },
        requested: result.lines.map((l) => l.name),
        rate: config.config.rate,
        date: new Date().toISOString(),
        planCode: config.period?.plan.code,
        estimated: result.options.find(x => x.code === config.period?.plan.code)?.total ?? result.e.total,
      },
      qty,
      comment: str(fd, 'comment') || null,
    })
    .select('id,no')
    .single();
  if (error || !data) fail('/orders/new', 'Не удалось создать заказ. Попробуйте ещё раз.');

  await notifyStaff(
    `🛒 ${config.period ? 'X ' + config.period.plan.code + ' · ' : ''}Новый заказ #${data.no} · ${clientCode(u.client_no)} · ${u.name}\n${url}\n${currency} ${price} × ${qty}`,
    `/admin/orders/${data.id}`,
    `Открыть заказ #${data.no}`,
  );
  revalidatePath('/orders');
  redirect(`/orders/${data.id}`);
}

export async function payOrder(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const back = `/orders/${id}`;

  const { error, data } = await db().rpc('px_pay', {
    who: u.id,
    ref_id: id,
    shipping: false,
    expected: num(fd, 'expected'),
    revision: str(fd, 'revision'),
  });
  if (error) {
    if (error.message.includes('STALE')) {
      await notifyStaff('Изменились условия расчёта. Нужен новый расчёт', '/admin' + back, 'Пересчитать');
      fail(back, 'Цена или льготы изменились. Запрошен перерасчёт.');
    }
    fail(back, error.message.includes('INSUFFICIENT') ? 'Недостаточно средств на балансе' : 'Не удалось провести оплату');
  }
  if (data)
    await notifyStaff('Оплачено · ' + clientCode(u.client_no) + ' · ' + money(num(fd, 'expected')), '/admin' + back, 'Открыть');
  revalidatePath('/orders');
  revalidatePath(back);
  revalidatePath('/home');
  redirect(back);
}

export async function cancelOrder(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const { data } = await db()
    .from('orders')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .in('status', ['new', 'priced'])
    .select('id')
    .maybeSingle();
  if (!data) fail(`/orders/${id}`, 'Этот заказ уже нельзя отменить');
  revalidatePath('/orders');
  redirect(`/orders/${id}`);
}

/* ---------------- Отправления ---------------- */

export async function createShipment(fd: FormData) {
  const u = await requireUser();
  const parcelIds = fd.getAll('parcel').map(String).filter(Boolean);
  const addressId = str(fd, 'address');
  const method = str(fd, 'method');
  if (parcelIds.length === 0) fail('/shipments/new', 'Выберите хотя бы одну посылку');
  if (!addressId) fail('/shipments/new', 'Выберите адрес доставки');

  const { data: addr } = await db().from('addresses').select('*').eq('id', addressId).eq('user_id', u.id).maybeSingle();
  if (!addr) fail('/shipments/new', 'Адрес не найден');

  const methods = (await getDeliveryMethods()).map((m) => m.name);
  if (!methods.includes(method)) fail('/shipments/new', 'Выберите вид доставки');

  // Услуги, которые клиент отметил при оформлении: только активные, доступные клиенту и подходящие к виду доставки
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const askedIds = Array.from(
    new Set(
      fd
        .getAll('service')
        .map(String)
        .filter((x) => uuidRe.test(x)),
    ),
  ).slice(0, 30);
  let requestedServices: string[] = [];
  if (askedIds.length > 0) {
    const { data: svcs } = await db()
      .from('extra_services')
      .select('id,methods,categories,active,client_choice')
      .in('id', askedIds)
      .eq('active', true)
      .eq('client_choice', true);
    requestedServices = (svcs ?? [])
      .filter((x) => serviceAvailable({ methods: x.methods ?? [], categories: [], active: true }, method, ''))
      .map((x) => x.id);
  }

  const addressText = `${addr.recipient}, ${addr.phone}, ${addr.city}, ${addr.address}`;
  const { data: sh, error } = await db()
    .from('shipments')
    .insert({
      user_id: u.id,
      address_text: addressText,
      method: method || null,
      comment: str(fd, 'comment') || null,
      requested_services: requestedServices,
    })
    .select('id,no')
    .single();
  if (error || !sh) fail('/shipments/new', 'Не удалось создать отправление');

  // Захватываем только свои посылки «на складе»
  const { data: taken } = await db()
    .from('parcels')
    .update({ status: 'in_shipment', shipment_id: sh.id })
    .in('id', parcelIds)
    .eq('user_id', u.id)
    .eq('status', 'in_stock')
    .select('id');
  if (!taken || taken.length === 0) {
    await db().from('shipments').delete().eq('id', sh.id);
    fail('/shipments/new', 'Выбранные посылки недоступны для отправки');
  }

  await notifyStaff(
    `🚚 Новое отправление #${sh.no} · ${clientCode(u.client_no)} · ${u.name} · посылок: ${taken.length}`,
    `/admin/shipments/${sh.id}`,
    `Открыть отправление #${sh.no}`,
  );
  revalidatePath('/shipments');
  revalidatePath('/warehouse');
  redirect(`/shipments/${sh.id}`);
}

export async function payShipment(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const back = `/shipments/${id}`;

  const { error, data } = await db().rpc('px_pay', {
    who: u.id,
    ref_id: id,
    shipping: true,
    expected: num(fd, 'expected'),
    revision: str(fd, 'revision'),
  });
  if (error) {
    if (error.message.includes('STALE')) {
      await notifyStaff('Изменились условия расчёта. Нужен новый расчёт', '/admin' + back, 'Пересчитать');
      fail(back, 'Цена или льготы изменились. Запрошен перерасчёт.');
    }
    fail(back, error.message.includes('INSUFFICIENT') ? 'Недостаточно средств на балансе' : 'Не удалось провести оплату');
  }
  if (data)
    await notifyStaff('Оплачено · ' + clientCode(u.client_no) + ' · ' + money(num(fd, 'expected')), '/admin' + back, 'Открыть');
  revalidatePath('/shipments');
  revalidatePath(back);
  redirect(back);
}

export async function cancelShipment(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const { data } = await db()
    .from('shipments')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .in('status', ['requested', 'priced'])
    .select('id')
    .maybeSingle();
  if (!data) fail(`/shipments/${id}`, 'Это отправление уже нельзя отменить');
  await db().from('parcels').update({ status: 'in_stock', shipment_id: null }).eq('shipment_id', id).eq('user_id', u.id);
  await releasePerks(id); // призы из кейсов возвращаются клиенту
  revalidatePath('/shipments');
  revalidatePath('/warehouse');
  redirect(`/shipments/${id}`);
}

/* ---------------- Кейсы ---------------- */

export type OpenCaseResult =
  | { ok: true; prize: { name: string; kind: string; amount: number; chance: number; perkDays: number } }
  | { ok: false; error: string };

const CASE_ERRORS: Record<string, string> = {
  not_found: 'Кейс не найден',
  already_opened: 'Этот кейс уже открыт',
  case_disabled: 'Этот кейс сейчас недоступен',
  need_telegram: 'Чтобы открыть кейс, привяжите Telegram: откройте приложение через бота и войдите в свой аккаунт',
  telegram_used: 'Подарок за регистрацию уже получен с этого Telegram',
  no_prizes: 'В кейсе пока нет призов. Попробуйте позже',
};

/**
 * Открыть кейс. Приз выбирает база данных (SQL open_case), одной транзакцией: награда начисляется один раз,
 * повторно открыть тот же кейс нельзя. Клиент получает только результат.
 */
export async function openCaseAction(grantId: string): Promise<OpenCaseResult> {
  const u = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(String(grantId))) return { ok: false, error: CASE_ERRORS.not_found };
  if (rateLimited(`opencase:${u.id}`, 20, 60_000)) return { ok: false, error: 'Слишком много попыток. Подождите минуту' };
  if ((await getCasesMode()) === 'off') return { ok: false, error: CASE_ERRORS.case_disabled };

  // Привязка Telegram обязательна (защита от мультиаккаунтов); админы открывают без неё, чтобы проверять дизайн
  const requireTg = (await getRequireTelegram()) && u.role !== 'admin';
  const { data, error } = await db().rpc('open_case', { p_grant: grantId, p_user: u.id, p_require_tg: requireTg });
  if (error) {
    console.error('open_case failed', error);
    return { ok: false, error: 'Не удалось открыть кейс. Попробуйте ещё раз' };
  }
  const r = data as {
    ok?: boolean;
    error?: string;
    name: string;
    kind: string;
    amount: number;
    chance: number;
    perk_days: number;
  } | null;
  if (!r || !r.ok) return { ok: false, error: CASE_ERRORS[r?.error ?? ''] ?? 'Не удалось открыть кейс' };

  // Страницы не обновляем здесь: иначе кейс исчез бы посреди анимации. Клиент вызовет router.refresh() после показа приза.
  return {
    ok: true,
    prize: { name: r.name, kind: r.kind, amount: Number(r.amount), chance: Number(r.chance), perkDays: Number(r.perk_days) },
  };
}

/* ---------------- Адреса, уведомления, пополнение ---------------- */

export async function addAddress(fd: FormData) {
  const u = await requireUser();
  const next = safeNext(str(fd, 'next'), '');
  const here = next ? `/more/addresses?next=${encodeURIComponent(next)}` : '/more/addresses';
  const row = { recipient: str(fd, 'recipient'), phone: str(fd, 'phone'), city: str(fd, 'city'), address: str(fd, 'address') };
  if (!row.recipient || !row.phone || !row.city || !row.address) fail(here, 'Заполните все поля адреса');
  await db()
    .from('addresses')
    .insert({ ...row, user_id: u.id });
  revalidatePath('/more/addresses');
  redirect(next || '/more/addresses');
}

export async function deleteAddress(fd: FormData) {
  const u = await requireUser();
  await db().from('addresses').delete().eq('id', str(fd, 'id')).eq('user_id', u.id);
  revalidatePath('/more/addresses');
  redirect('/more/addresses');
}

export async function toggleNotify() {
  const u = await requireUser();
  await db().from('users').update({ notify: !u.notify }).eq('id', u.id);
  revalidatePath('/more');
  redirect('/more');
}

export async function createTopup(fd: FormData) {
  const u = await requireUser();
  // Не больше 10 заявок на пополнение в час с одного аккаунта
  if (rateLimited(`topup:${u.id}`, 10, 3_600_000)) fail('/more/balance', 'Слишком много заявок за час. Попробуйте позже');
  const amount = num(fd, 'amount');
  const method = str(fd, 'method');
  if (!Number.isFinite(amount) || amount < 100) fail('/more/balance', 'Минимальная сумма пополнения — 100 ₽');
  if (!TOPUP_METHODS.includes(method)) fail('/more/balance', 'Выберите способ оплаты');
  await db()
    .from('topups')
    .insert({ user_id: u.id, amount, method, comment: str(fd, 'comment') || null });
  await notifyStaff(
    `💳 Заявка на пополнение ${money(amount)} · ${clientCode(u.client_no)} · ${u.name} · ${method}`,
    '/admin/topups',
    'Открыть пополнения',
  );
  revalidatePath('/more/balance');
  redirect('/more/balance?ok=1');
}
