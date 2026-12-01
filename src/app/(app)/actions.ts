'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { applyTx, InsufficientFunds } from '@/lib/ledger';
import { fail, num, safeNext, str } from '@/lib/forms';
import { notifyStaff } from '@/lib/notify';
import { clientCode } from '@/lib/config';
import { platformFromUrl, money, TOPUP_METHODS } from '@/lib/format';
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
  const qty = Math.floor(num(fd, 'qty'));
  const price = num(fd, 'price_cny');
  if (!/^https:\/\/\S+$/i.test(url)) fail('/orders/new', 'Ссылка должна начинаться с https://');
  if (!Number.isFinite(qty) || qty < 1) fail('/orders/new', 'Количество — не меньше 1');
  if (!Number.isFinite(price) || price <= 0) fail('/orders/new', 'Укажите стоимость товара за 1 шт. в юанях');

  const { data, error } = await db()
    .from('orders')
    .insert({
      user_id: u.id,
      url,
      platform: platformFromUrl(url),
      size: str(fd, 'size') || null,
      color: str(fd, 'color') || null,
      client_price_cny: Math.round(price * 100) / 100,
      qty,
      comment: str(fd, 'comment') || null,
    })
    .select('id,no')
    .single();
  if (error || !data) fail('/orders/new', 'Не удалось создать заказ. Попробуйте ещё раз.');

  await notifyStaff(`🛒 Новый заказ #${data.no} · ${clientCode(u.client_no)} · ${u.name}\n${url}\n¥${price} × ${qty}`, `/admin/orders/${data.id}`, `Открыть заказ #${data.no}`);
  revalidatePath('/orders');
  redirect(`/orders/${data.id}`);
}

export async function payOrder(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const back = `/orders/${id}`;

  // Сначала атомарно захватываем заказ: второй клик не найдёт status='priced'.
  // Сумма с экрана (expected) должна совпасть с текущей ценой: если менеджер успел пересчитать, клиент платит только за то, что видел.
  const expected = num(fd, 'expected');
  let claim = db()
    .from('orders')
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .eq('status', 'priced');
  if (Number.isFinite(expected)) claim = claim.eq('total_rub', expected);
  const { data: o } = await claim.select('id,no,total_rub').maybeSingle();
  if (!o) {
    // Повторный клик по уже оплаченному заказу — не ошибка, просто показываем заказ
    const { data: cur } = await db().from('orders').select('status').eq('id', id).eq('user_id', u.id).maybeSingle();
    if (cur && ['paid', 'purchased', 'to_warehouse', 'at_warehouse'].includes(cur.status)) redirect(back);
    if (cur?.status === 'priced') fail(back, 'Стоимость заказа изменилась. Обновите страницу и проверьте цену');
    fail(back, 'Заказ недоступен для оплаты');
  }

  const total = Number(o.total_rub);
  const revert = () =>
    db().from('orders').update({ status: 'priced', updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'paid');

  if (!(total > 0)) {
    await revert();
    fail(back, 'Стоимость заказа ещё не рассчитана');
  }

  try {
    await applyTx(u.id, -total, 'order', `Оплата заказа #${o.no}`, o.id, u.id);
  } catch (e) {
    await revert();
    if (e instanceof InsufficientFunds) {
      const { data: fresh } = await db().from('users').select('balance').eq('id', u.id).single();
      const diff = Math.max(0, total - Number(fresh?.balance ?? 0));
      fail(back, `Недостаточно средств. Пополните баланс на ${money(diff)}`);
    }
    fail(back, 'Не удалось списать оплату. Попробуйте позже.');
  }

  await notifyStaff(`💰 Заказ #${o.no} оплачен · ${clientCode(u.client_no)} · ${money(total)}`, `/admin/orders/${o.id}`, `Открыть заказ #${o.no}`);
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
  if (methods.length > 0 && !methods.includes(method)) fail('/shipments/new', 'Выберите вид доставки');

  // Услуги, которые клиент отметил при оформлении: только активные, доступные клиенту и подходящие к виду доставки
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const askedIds = Array.from(new Set(fd.getAll('service').map(String).filter((x) => uuidRe.test(x)))).slice(0, 30);
  let requestedServices: string[] = [];
  if (askedIds.length > 0) {
    const { data: svcs } = await db()
      .from('extra_services')
      .select('id,methods,categories,active,client_choice')
      .in('id', askedIds)
      .eq('active', true)
      .eq('client_choice', true);
    requestedServices = (svcs ?? []).filter((x) => serviceAvailable({ methods: x.methods ?? [], categories: [], active: true }, method, '')).map((x) => x.id);
  }

  const addressText = `${addr.recipient}, ${addr.phone}, ${addr.city}, ${addr.address}`;
  const { data: sh, error } = await db()
    .from('shipments')
    .insert({ user_id: u.id, address_text: addressText, method: method || null, comment: str(fd, 'comment') || null, requested_services: requestedServices })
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

  await notifyStaff(`🚚 Новое отправление #${sh.no} · ${clientCode(u.client_no)} · ${u.name} · посылок: ${taken.length}`, `/admin/shipments/${sh.id}`, `Открыть отправление #${sh.no}`);
  revalidatePath('/shipments');
  revalidatePath('/warehouse');
  redirect(`/shipments/${sh.id}`);
}

export async function payShipment(fd: FormData) {
  const u = await requireUser();
  const id = str(fd, 'id');
  const back = `/shipments/${id}`;

  // Сумма с экрана (expected) должна совпасть с текущей ценой: если менеджер успел пересчитать, клиент платит только за то, что видел
  const expected = num(fd, 'expected');
  let claim = db()
    .from('shipments')
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .eq('status', 'priced');
  if (Number.isFinite(expected)) claim = claim.eq('cost_rub', expected);
  const { data: s } = await claim.select('id,no,cost_rub').maybeSingle();
  if (!s) {
    const { data: cur } = await db().from('shipments').select('status').eq('id', id).eq('user_id', u.id).maybeSingle();
    if (cur && ['paid', 'sent', 'in_transit', 'arrived', 'delivered'].includes(cur.status)) redirect(back);
    if (cur?.status === 'priced') fail(back, 'Стоимость отправления изменилась. Обновите страницу и проверьте цену');
    fail(back, 'Отправление недоступно для оплаты');
  }

  const cost = Number(s.cost_rub);
  const revert = () =>
    db().from('shipments').update({ status: 'priced', updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'paid');

  if (!(cost > 0)) {
    await revert();
    fail(back, 'Стоимость отправления ещё не рассчитана');
  }

  try {
    await applyTx(u.id, -cost, 'shipment', `Оплата отправления #${s.no}`, s.id, u.id);
  } catch (e) {
    await revert();
    if (e instanceof InsufficientFunds) {
      const { data: fresh } = await db().from('users').select('balance').eq('id', u.id).single();
      const diff = Math.max(0, cost - Number(fresh?.balance ?? 0));
      fail(back, `Недостаточно средств. Пополните баланс на ${money(diff)}`);
    }
    fail(back, 'Не удалось списать оплату. Попробуйте позже.');
  }

  await notifyStaff(`💰 Отправление #${s.no} оплачено · ${clientCode(u.client_no)} · ${money(cost)}`, `/admin/shipments/${s.id}`, `Открыть отправление #${s.no}`);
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
  const r = data as { ok?: boolean; error?: string; name: string; kind: string; amount: number; chance: number; perk_days: number } | null;
  if (!r || !r.ok) return { ok: false, error: CASE_ERRORS[r?.error ?? ''] ?? 'Не удалось открыть кейс' };

  // Страницы не обновляем здесь: иначе кейс исчез бы посреди анимации. Клиент вызовет router.refresh() после показа приза.
  return { ok: true, prize: { name: r.name, kind: r.kind, amount: Number(r.amount), chance: Number(r.chance), perkDays: Number(r.perk_days) } };
}

/* ---------------- Адреса, уведомления, пополнение ---------------- */

export async function addAddress(fd: FormData) {
  const u = await requireUser();
  const next = safeNext(str(fd, 'next'), '');
  const here = next ? `/more/addresses?next=${encodeURIComponent(next)}` : '/more/addresses';
  const row = { recipient: str(fd, 'recipient'), phone: str(fd, 'phone'), city: str(fd, 'city'), address: str(fd, 'address') };
  if (!row.recipient || !row.phone || !row.city || !row.address) fail(here, 'Заполните все поля адреса');
  await db().from('addresses').insert({ ...row, user_id: u.id });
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
  await db().from('topups').insert({ user_id: u.id, amount, method, comment: str(fd, 'comment') || null });
  await notifyStaff(`💳 Заявка на пополнение ${money(amount)} · ${clientCode(u.client_no)} · ${u.name} · ${method}`, '/admin/topups', 'Открыть пополнения');
  revalidatePath('/more/balance');
  redirect('/more/balance?ok=1');
}
