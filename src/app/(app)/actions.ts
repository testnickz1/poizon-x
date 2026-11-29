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

/* ---------------- Заказы ---------------- */

export async function createOrder(fd: FormData) {
  const u = await requireUser();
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

  // Сначала атомарно захватываем заказ: второй клик не найдёт status='priced'
  const { data: o } = await db()
    .from('orders')
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .eq('status', 'priced')
    .select('id,no,total_rub')
    .maybeSingle();
  if (!o) {
    // Повторный клик по уже оплаченному заказу — не ошибка, просто показываем заказ
    const { data: cur } = await db().from('orders').select('status').eq('id', id).eq('user_id', u.id).maybeSingle();
    if (cur && ['paid', 'purchased', 'to_warehouse', 'at_warehouse'].includes(cur.status)) redirect(back);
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
  const askedIds = fd.getAll('service').map(String).filter(Boolean);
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

  const { data: s } = await db()
    .from('shipments')
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', u.id)
    .eq('status', 'priced')
    .select('id,no,cost_rub')
    .maybeSingle();
  if (!s) {
    const { data: cur } = await db().from('shipments').select('status').eq('id', id).eq('user_id', u.id).maybeSingle();
    if (cur && ['paid', 'sent', 'in_transit', 'arrived', 'delivered'].includes(cur.status)) redirect(back);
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
  revalidatePath('/shipments');
  revalidatePath('/warehouse');
  redirect(`/shipments/${id}`);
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
  const amount = num(fd, 'amount');
  const method = str(fd, 'method');
  if (!Number.isFinite(amount) || amount < 100) fail('/more/balance', 'Минимальная сумма пополнения — 100 ₽');
  if (!TOPUP_METHODS.includes(method)) fail('/more/balance', 'Выберите способ оплаты');
  await db().from('topups').insert({ user_id: u.id, amount, method, comment: str(fd, 'comment') || null });
  await notifyStaff(`💳 Заявка на пополнение ${money(amount)} · ${clientCode(u.client_no)} · ${u.name} · ${method}`, '/admin/topups', 'Открыть пополнения');
  revalidatePath('/more/balance');
  redirect('/more/balance?ok=1');
}
