'use server';

import { revalidatePath } from 'next/cache';
import { db, User } from '@/lib/db';
import { requireStaff, requireAdmin } from '@/lib/auth';
import { applyTx, InsufficientFunds } from '@/lib/ledger';
import { done, fail, num, str } from '@/lib/forms';
import { notify } from '@/lib/notify';
import { uploadPhotos } from '@/lib/upload';
import { getSettings } from '@/lib/settings';
import { tierOf, loadTiers } from '@/lib/loyalty';
import { ORDER_STATUS, SHIPMENT_STATUS, kg, money } from '@/lib/format';
import { parseClientCode, clientCode, PREFIX } from '@/lib/config';
import { generateTrack } from '@/lib/track';
import { sanitizeLines, sumLines, splitList, type Line } from '@/lib/extras';

const now = () => new Date().toISOString();
const round2 = (n: number) => Math.round(n * 100) / 100;

async function photosOrFail(fd: FormData, back: string): Promise<string[]> {
  try {
    return await uploadPhotos(fd);
  } catch (e) {
    fail(back, e instanceof Error ? e.message : 'Не удалось загрузить фото');
  }
}

/* ======================= Заказы ======================= */

export async function calcOrder(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const back = `/admin/orders/${id}`;
  const price = num(fd, 'price_cny');
  const rate = num(fd, 'rate');
  const title = str(fd, 'title');
  if (!(price > 0)) fail(back, 'Укажите цену за штуку в ¥');
  if (!(rate > 0)) fail(back, 'Укажите курс');

  const { data: o } = await db().from('orders').select('id,no,user_id,qty,status').eq('id', id).maybeSingle();
  if (!o) fail(back, 'Заказ не найден');
  if (o.status !== 'new' && o.status !== 'priced') fail(back, 'Заказ уже оплачен — пересчитать нельзя');

  // Только стоимость товара. Комиссия, страховка и доставка добавляются позже — при расчёте отправления.
  const total = round2(price * o.qty * rate);
  const { data: upd } = await db()
    .from('orders')
    .update({
      title: title || null,
      price_cny: price,
      rate,
      service_fee: 0,
      total_rub: total,
      manager_note: str(fd, 'manager_note') || null,
      status: 'priced',
      updated_at: now(),
    })
    .eq('id', id)
    .in('status', ['new', 'priced'])
    .select('id')
    .maybeSingle();
  if (!upd) fail(back, 'Статус заказа изменился, обновите страницу');

  await notify(o.user_id, `Заказ #${o.no} рассчитан: ${money(total)}. Оплатите в приложении`, `/orders/${id}`);
  revalidatePath('/admin/orders');
  revalidatePath(back);
  done(back, `Рассчитано: ${money(total)}. Клиент уведомлён`);
}

async function ensureParcel(order: { id: string; user_id: string; title: string | null; url: string }, patch: Record<string, unknown>) {
  const { data: p } = await db().from('parcels').select('id').eq('order_id', order.id).maybeSingle();
  if (p) {
    await db().from('parcels').update(patch).eq('id', p.id);
  } else {
    await db().from('parcels').insert({
      user_id: order.user_id,
      order_id: order.id,
      source: 'order',
      title: order.title || order.url,
      ...patch,
    });
  }
}

export async function setOrderStatus(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const status = str(fd, 'status');
  const back = `/admin/orders/${id}`;
  if (!status) fail(back, 'Выберите новый статус');
  if (!ORDER_STATUS[status] || status === 'new' || status === 'priced') fail(back, 'Недопустимый статус. Расчёт делается формой выше.');

  const { data: o } = await db().from('orders').select('*').eq('id', id).maybeSingle();
  if (!o) fail(back, 'Заказ не найден');
  if (o.status === 'cancelled') fail(back, 'Заказ отменён — статус менять нельзя');
  if (status === 'cancelled' && o.status === 'at_warehouse') fail(back, 'Товар уже на складе — отменить заказ нельзя');

  const track = str(fd, 'track');
  const weight = num(fd, 'weight');
  if (status === 'at_warehouse' && !(weight > 0)) fail(back, 'Укажите вес посылки');
  const photos = await photosOrFail(fd, back);

  const { data: upd } = await db()
    .from('orders')
    .update({ status, photo_urls: [...(o.photo_urls ?? []), ...photos], updated_at: now() })
    .eq('id', id)
    .eq('status', o.status)
    .select('id')
    .maybeSingle();
  if (!upd) fail(back, 'Статус уже изменился, обновите страницу');

  let text = `Заказ #${o.no}: ${ORDER_STATUS[status].label}`;
  let trackUsed = '';

  if (status === 'to_warehouse' || status === 'at_warehouse') {
    // Трек: введённый вручную → уже сохранённый у посылки → сгенерированный. Заданный ранее трек не затираем.
    const { data: existing } = await db().from('parcels').select('track').eq('order_id', id).maybeSingle();
    trackUsed = track || existing?.track || generateTrack(`${PREFIX}${o.no}`);
    text += `\nТрек: ${trackUsed}`;
  }

  if (status === 'to_warehouse') {
    await ensureParcel(o, { status: 'incoming', track: trackUsed });
  } else if (status === 'at_warehouse') {
    await ensureParcel(o, { status: 'in_stock', weight_kg: weight, photo_urls: [...(o.photo_urls ?? []), ...photos], arrived_at: now(), track: trackUsed });
    await awardOrder(id, staff.id); // кешбэк от стоимости товара, уровень и рефералы
  } else if (status === 'cancelled') {
    await db().from('parcels').delete().eq('order_id', id).eq('status', 'incoming');
    // Возвращаем ровно то, что реально было списано с баланса по этому заказу (за вычетом уже возвращённого).
    // Так статус, выставленный вручную без оплаты, не создаст «возврат» денег, которых клиент не платил.
    const { data: txs } = await db().from('transactions').select('amount').eq('ref_id', o.id).in('kind', ['order', 'refund']);
    const charged = -(txs ?? []).reduce((a, t) => a + Number(t.amount), 0);
    if (charged > 0) {
      await applyTx(o.user_id, round2(charged), 'refund', `Возврат по заказу #${o.no}`, o.id, staff.id);
      text += '. Сумма возвращена на баланс';
    }
  }

  await notify(o.user_id, text, `/orders/${id}`);
  revalidatePath('/admin/orders');
  revalidatePath('/admin/parcels');
  revalidatePath(back);
  done(back, trackUsed ? `Статус обновлён · трек ${trackUsed}` : 'Статус обновлён');
}

/* ======================= Склад ======================= */

export async function receiveParcel(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const back = '/admin/parcels';
  const weight = num(fd, 'weight');
  if (!(weight > 0)) fail(back, 'Укажите вес посылки');
  const photos = await photosOrFail(fd, back);

  const { data: p } = await db()
    .from('parcels')
    .update({ status: 'in_stock', weight_kg: weight, arrived_at: now() })
    .eq('id', id)
    .eq('status', 'incoming')
    .select('*')
    .maybeSingle();
  if (!p) fail(back, 'Посылка уже принята');
  if (photos.length) await db().from('parcels').update({ photo_urls: [...(p.photo_urls ?? []), ...photos] }).eq('id', id);

  if (p.order_id) {
    const { data: o } = await db().from('orders').select('photo_urls,status').eq('id', p.order_id).maybeSingle();
    if (o && o.status !== 'cancelled') {
      await db()
        .from('orders')
        .update({ status: 'at_warehouse', photo_urls: [...(o.photo_urls ?? []), ...photos], updated_at: now() })
        .eq('id', p.order_id);
      await awardOrder(p.order_id, staff.id); // кешбэк от стоимости товара, уровень и рефералы
    }
  }

  await notify(p.user_id, `Посылка принята: ${p.title || 'без названия'} · ${kg(weight)}. Фото уже в приложении`, '/warehouse');
  revalidatePath('/admin/parcels');
  done(back, `Посылка принята · ${kg(weight)}`);
}

export async function receiveManual(fd: FormData) {
  await requireStaff();
  const back = '/admin/parcels';
  const no = parseClientCode(str(fd, 'code'));
  const weight = num(fd, 'weight');
  if (no == null) fail(back, 'Введите личный номер клиента');
  if (!(weight > 0)) fail(back, 'Укажите вес посылки');
  const { data: user } = await db().from('users').select('id').eq('client_no', no).maybeSingle();
  if (!user) fail(back, `Клиент ${clientCode(no)} не найден`);
  const photos = await photosOrFail(fd, back);

  await db().from('parcels').insert({
    user_id: user.id,
    source: 'manual',
    title: str(fd, 'title') || 'Посылка без заявки',
    track: str(fd, 'track') || generateTrack(`${PREFIX}P`),
    status: 'in_stock',
    weight_kg: weight,
    photo_urls: photos,
    arrived_at: now(),
  });
  await notify(user.id, `Посылка принята · ${kg(weight)}. Фото уже в приложении`, '/warehouse');
  revalidatePath('/admin/parcels');
  done(back + '?tab=in_stock', `Посылка принята на склад клиента ${clientCode(no)}`);
}

/* ======================= Отправления ======================= */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const numOrZero = (fd: FormData, key: string) => (str(fd, key) === '' ? 0 : num(fd, key));

export async function calcShipment(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const back = `/admin/shipments/${id}`;
  const weight = num(fd, 'weight');
  const delivery = numOrZero(fd, 'delivery');
  const insurance = numOrZero(fd, 'insurance');
  const commission = numOrZero(fd, 'commission');
  if (!(weight > 0)) fail(back, 'Укажите вес');
  if (![delivery, insurance, commission].every((v) => Number.isFinite(v) && v >= 0)) fail(back, 'Суммы доставки, страховки и комиссии не могут быть отрицательными');

  // Услуги, надбавки, скидки и ручная корректировка приходят списком строк (JSON из формы расчёта)
  let lines: Line[] = [];
  try {
    lines = sanitizeLines(JSON.parse(str(fd, 'lines') || '[]'));
  } catch {
    fail(back, 'Не удалось разобрать услуги и надбавки. Обновите страницу и повторите');
  }
  if (lines.some((l) => l.kind === 'adjustment' && !l.note)) fail(back, 'Для ручной корректировки укажите комментарий');
  const extras = sumLines(lines);
  const cost = round2(delivery + insurance + commission + extras);
  if (!(cost > 0)) fail(back, 'Итоговая стоимость должна быть больше нуля');
  const ruleId = str(fd, 'rule_id');

  const { data: s } = await db()
    .from('shipments')
    .update({
      weight_kg: weight,
      delivery_rub: round2(delivery),
      insurance_rub: round2(insurance),
      commission_rub: round2(commission),
      extras_rub: extras,
      category: str(fd, 'category') || null,
      commission_rule_id: UUID_RE.test(ruleId) ? ruleId : null,
      cost_rub: cost,
      status: 'priced',
      priced_by: staff.id,
      priced_at: now(),
      updated_at: now(),
    })
    .eq('id', id)
    .in('status', ['requested', 'priced'])
    .select('id,no,user_id')
    .maybeSingle();
  if (!s) fail(back, 'Отправление уже оплачено или отменено — пересчитать нельзя');

  // Пересохраняем строки расчёта (снимок названий и сумм)
  await db().from('shipment_lines').delete().eq('shipment_id', id);
  if (lines.length > 0) {
    await db()
      .from('shipment_lines')
      .insert(lines.map((l) => ({ shipment_id: id, kind: l.kind, ref_id: l.ref_id, name: l.name, amount: l.amount, note: l.note ?? null, created_by: staff.id })));
  }

  const lineText = lines.map((l) => `\n• ${l.name}: ${l.amount < 0 ? '−' : '+'}${money(Math.abs(l.amount))}`).join('');
  await notify(
    s.user_id,
    `Отправление #${s.no} рассчитано: ${kg(weight)}\nДоставка ${money(delivery)} · страховка ${money(insurance)} · комиссия ${money(commission)}${lineText}\nИтого ${money(cost)}. Оплатите в приложении`,
    `/shipments/${id}`,
  );
  revalidatePath('/admin/shipments');
  revalidatePath(back);
  done(back, `Расчёт сохранён: ${money(cost)}. Клиент уведомлён`);
}

/**
 * При «Получено» копим вес отправленного. Кешбэк и рефералы теперь считаются от стоимости ТОВАРА
 * и начисляются, когда заказ приехал на склад (см. awardOrder).
 */
async function awardDelivery(shipment: { id: string; no: number; user_id: string; cost_rub: number | null; weight_kg: number | null }) {
  const { data: claimed } = await db()
    .from('shipments')
    .update({ cashback_paid: true }) // метка «учтено», чтобы вес не добавился дважды
    .eq('id', shipment.id)
    .eq('cashback_paid', false)
    .select('id')
    .maybeSingle();
  if (!claimed) return; // уже учтено

  const w = Number(shipment.weight_kg) || 0;
  if (w > 0) {
    const { data: user } = await db().from('users').select('shipped_kg').eq('id', shipment.user_id).single();
    await db().from('users').update({ shipped_kg: Number(user?.shipped_kg ?? 0) + w }).eq('id', shipment.user_id);
  }
}

/**
 * Заказ приехал на склад. Каждый заказ учитывается один раз (orders.cashback_paid):
 * 1) кешбэк по уровню клиента от стоимости товара;
 * 2) сумма выкупа растёт (по ней определяется уровень);
 * 3) рефералы: другу приветственный бонус (один раз), пригласившему процент с заказа друга (в пределах срока).
 */
async function awardOrder(orderId: string, staffId: string) {
  const { data: o } = await db()
    .from('orders')
    .update({ cashback_paid: true })
    .eq('id', orderId)
    .eq('cashback_paid', false)
    .eq('status', 'at_warehouse')
    .select('id,no,user_id,total_rub')
    .maybeSingle();
  if (!o) return;
  const goods = round2(Number(o.total_rub) || 0);
  if (!(goods > 0)) return;

  const { data: user } = await db().from('users').select('*').eq('id', o.user_id).single();
  const u = user as User;
  const settings = await getSettings();
  const tiers = await loadTiers();

  // 1. Кешбэк по уровню клиента на момент прихода заказа
  const before = tierOf(u.spent_rub, tiers);
  const cashback = round2((goods * before.tier.pct) / 100);
  if (cashback > 0) {
    await applyTx(u.id, cashback, 'cashback', `Кешбэк ${before.tier.pct}% за заказ #${o.no}`, o.id, staffId);
    await notify(u.id, `Кешбэк ${money(cashback)} (${before.tier.pct}% от стоимости товара) за заказ #${o.no} зачислен на баланс`, '/more/balance');
  }

  // 2. Накопленная сумма выкупа
  const spentNow = round2(Number(u.spent_rub) + goods);
  await db().from('users').update({ spent_rub: spentNow }).eq('id', u.id);
  const after = tierOf(spentNow, tiers);
  if (after.index > before.index) {
    await notify(u.id, `Новый уровень: «${after.tier.name}». Кешбэк теперь ${after.tier.pct}%`, '/more/referral');
  }

  // 3. Рефералы
  if (u.referred_by) {
    // Приветственный бонус другу: один раз, за первый выкупленный заказ
    if (!u.referral_bonus_paid && settings.referral_bonus > 0) {
      const { data: flag } = await db()
        .from('users')
        .update({ referral_bonus_paid: true })
        .eq('id', u.id)
        .eq('referral_bonus_paid', false)
        .select('id')
        .maybeSingle();
      if (flag) {
        await applyTx(u.id, settings.referral_bonus, 'referral', 'Приветственный бонус по приглашению', o.id, staffId);
        await notify(u.id, `Приветственный бонус за приглашение: +${money(settings.referral_bonus)}`, '/more/balance');
      }
    }
    // Процент пригласившему с каждого заказа друга, пока не истёк срок (0 месяцев — без ограничения)
    const months = settings.referral_months;
    const withinTerm = months === 0 || Date.now() - new Date(u.created_at).getTime() <= months * 30.44 * 24 * 3600 * 1000;
    const refAmount = round2((goods * settings.referral_percent) / 100);
    if (settings.referral_percent > 0 && withinTerm && refAmount > 0) {
      await applyTx(u.referred_by, refAmount, 'referral', `Процент ${settings.referral_percent}% с заказа #${o.no} вашего друга`, o.id, staffId);
      await notify(u.referred_by, `Заказ вашего друга выкуплен: вам +${money(refAmount)}`, '/more/balance');
    }
  }
}

export async function setShipmentStatus(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const status = str(fd, 'status');
  const back = `/admin/shipments/${id}`;
  if (!SHIPMENT_STATUS[status]) fail(back, 'Недопустимый статус');

  const { data: s } = await db().from('shipments').select('*').eq('id', id).maybeSingle();
  if (!s) fail(back, 'Отправление не найдено');
  if (s.status === 'cancelled') fail(back, 'Отправление отменено — статус менять нельзя');
  if (s.status === 'delivered' && status !== 'delivered') fail(back, 'Отправление уже получено клиентом');
  if (['requested', 'priced'].includes(status) && !['requested', 'priced'].includes(s.status)) {
    fail(back, 'Нельзя вернуть отправление к расчёту после оплаты');
  }
  if (['sent', 'in_transit', 'arrived', 'delivered'].includes(status) && ['requested', 'priced'].includes(s.status)) {
    fail(back, 'Клиент ещё не оплатил отправление');
  }
  if (status === 'paid' && s.status !== 'paid') fail(back, 'Оплата проходит с баланса клиента');

  let track: string | null = str(fd, 'track') || s.track;
  // Трек нужен, как только посылка уехала: не введён вручную и не задан раньше — создаём сами
  if (!track && ['sent', 'in_transit', 'arrived', 'delivered'].includes(status)) track = generateTrack(`${PREFIX}${s.no}`);
  const { data: upd } = await db()
    .from('shipments')
    .update({ status, track: track || null, updated_at: now() })
    .eq('id', id)
    .eq('status', s.status)
    .select('id')
    .maybeSingle();
  if (!upd && s.status !== status) fail(back, 'Статус уже изменился, обновите страницу');

  let text = `Отправление #${s.no}: ${SHIPMENT_STATUS[status].label}`;
  if (track) text += `\nТрек: ${track}`;

  if (status === 'cancelled') {
    await db().from('parcels').update({ status: 'in_stock', shipment_id: null }).eq('shipment_id', id);
    if (!['requested', 'priced'].includes(s.status) && Number(s.cost_rub) > 0) {
      await applyTx(s.user_id, Number(s.cost_rub), 'refund', `Возврат по отправлению #${s.no}`, s.id, staff.id);
      text += '\nСумма возвращена на баланс';
    }
  } else if (['sent', 'in_transit', 'arrived', 'delivered'].includes(status)) {
    await db().from('parcels').update({ status: 'shipped' }).eq('shipment_id', id);
  }
  if (status === 'delivered') await awardDelivery(s);

  if (s.status !== status) await notify(s.user_id, text, `/shipments/${id}`);
  revalidatePath('/admin/shipments');
  revalidatePath(back);
  if (track && track !== s.track) done(back, `Статус обновлён · трек ${track}`);
  done(back, 'Статус обновлён');
}

/* ======================= Пополнения ======================= */

export async function processTopup(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const approve = str(fd, 'decision') === 'confirm';
  const back = '/admin/topups';

  const { data: t } = await db()
    .from('topups')
    .update({ status: approve ? 'confirmed' : 'rejected', processed_by: staff.id, processed_at: now() })
    .eq('id', id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (!t) fail(back, 'Заявка уже обработана');

  if (approve) {
    const fact = num(fd, 'fact');
    const amount = fact > 0 ? round2(fact) : Number(t.amount);
    try {
      await applyTx(t.user_id, amount, 'topup', `Пополнение (${t.method ?? '—'})`, t.id, staff.id);
    } catch {
      await db().from('topups').update({ status: 'pending', processed_by: null, processed_at: null }).eq('id', id);
      fail(back, 'Не удалось зачислить деньги');
    }
    await db().from('topups').update({ amount }).eq('id', id);
    await notify(t.user_id, `Баланс пополнен на ${money(amount)}`, '/more/balance');
  } else {
    await notify(t.user_id, `Заявка на пополнение ${money(t.amount)} отклонена. Напишите менеджеру`, '/more/balance');
  }
  revalidatePath(back);
  done(back, approve ? 'Зачислено' : 'Отклонено');
}

/* ======================= Клиенты и настройки ======================= */

export async function adjustBalance(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const back = `/admin/users/${id}`;
  const amount = num(fd, 'amount');
  const note = str(fd, 'note');
  if (!Number.isFinite(amount) || amount === 0) fail(back, 'Укажите сумму (+ или −)');
  if (!note) fail(back, 'Укажите основание');
  try {
    await applyTx(id, round2(amount), 'adjust', note, null, staff.id);
  } catch (e) {
    if (e instanceof InsufficientFunds) fail(back, 'Списание не может увести баланс в минус');
    fail(back, 'Не удалось изменить баланс');
  }
  revalidatePath(back);
  done(back, 'Баланс изменён');
}

export async function setRole(fd: FormData) {
  const admin = await requireAdmin();
  const id = str(fd, 'id');
  const role = str(fd, 'role');
  const back = `/admin/users/${id}`;
  if (!['client', 'manager', 'admin'].includes(role)) fail(back, 'Недопустимая роль');
  if (id === admin.id && role !== 'admin') fail(back, 'Нельзя снять права админа с самого себя');
  await db().from('users').update({ role }).eq('id', id);
  revalidatePath(back);
  done(back, 'Роль изменена');
}

export async function saveSettings(fd: FormData) {
  await requireAdmin();
  const back = '/admin/settings';
  const numbers = ['cny_rate', 'service_fee', 'referral_bonus', 'referral_percent', 'referral_months', 'insurance_percent'];
  if (num(fd, 'referral_percent') > 100) fail(back, 'Реферальный процент не может быть больше 100');
  if (!Number.isInteger(num(fd, 'referral_months'))) fail(back, 'Срок в месяцах — целое число (0 — без ограничения)');
  const texts = ['warehouse_address', 'topup_instructions'];
  const rows: { key: string; value: unknown }[] = [];
  for (const k of numbers) {
    const v = num(fd, k);
    if (!Number.isFinite(v) || v < 0) fail(back, `Некорректное значение: ${k}`);
    rows.push({ key: k, value: v });
  }
  for (const k of texts) rows.push({ key: k, value: String(fd.get(k) ?? '').trim() });
  const { error } = await db().from('settings').upsert(rows, { onConflict: 'key' });
  if (error) fail(back, 'Не удалось сохранить настройки');
  revalidatePath('/', 'layout');
  done(back, 'Настройки сохранены');
}

/* ======================= Цены и услуги (страница /admin/pricing) ======================= */

const PRICING = '/admin/pricing';
const sortOf = (fd: FormData) => {
  const n = Math.floor(num(fd, 'sort'));
  return Number.isFinite(n) ? n : 0;
};
const optNum = (fd: FormData, key: string) => (str(fd, key) === '' ? null : num(fd, key));

/* ----- Виды комиссии ----- */

const FEE_TYPE_KEYS = ['fixed', 'percent', 'per_kg'];

export async function saveRule(fd: FormData) {
  await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const value = num(fd, 'value');
  const feeType = str(fd, 'fee_type');
  if (!name) fail(back, 'Укажите название правила');
  if (!FEE_TYPE_KEYS.includes(feeType)) fail(back, 'Выберите тип комиссии');
  if (!Number.isFinite(value) || value < 0) fail(back, 'Укажите размер комиссии');
  if (feeType === 'percent' && value > 100) fail(back, 'Процент не может быть больше 100');

  const row = {
    name,
    category: str(fd, 'category') || null,
    min_kg: 0, // вес в правилах комиссии не используется
    max_kg: null,
    fee_type: feeType,
    value: round2(value),
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id
    ? await db().from('commission_rules').update(row).eq('id', id)
    : await db().from('commission_rules').insert(row);
  if (error) fail(back, 'Не удалось сохранить правило');
  revalidatePath(back);
  done(back, id ? 'Правило сохранено' : 'Правило добавлено');
}

export async function deleteRule(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) await db().from('commission_rules').delete().eq('id', id);
  revalidatePath(PRICING);
  done(PRICING, 'Правило удалено');
}

/* ----- Виды доставки (тарифы) ----- */

export async function saveTariff(fd: FormData) {
  await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const perKg = num(fd, 'per_kg');
  const minRaw = str(fd, 'min_cost');
  const minCost = minRaw === '' ? 0 : num(fd, 'min_cost');
  if (!name) fail(back, 'Укажите название вида доставки');
  if (!Number.isFinite(perKg) || perKg < 0) fail(back, 'Укажите стоимость за 1 кг');
  if (!Number.isFinite(minCost) || minCost < 0) fail(back, 'Минимальная стоимость — не меньше 0');
  const row = {
    name,
    days: str(fd, 'days') || null,
    description: str(fd, 'description') || null,
    per_kg: round2(perKg),
    min_cost: round2(minCost),
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id ? await db().from('delivery_tariffs').update(row).eq('id', id) : await db().from('delivery_tariffs').insert(row);
  if (error) fail(back, 'Не удалось сохранить вид доставки');
  revalidatePath(back);
  revalidatePath('/shipments/new');
  done(back, id ? 'Вид доставки сохранён' : 'Вид доставки добавлен');
}

export async function deleteTariff(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) await db().from('delivery_tariffs').delete().eq('id', id);
  revalidatePath(PRICING);
  done(PRICING, 'Вид доставки удалён');
}

/* ----- Доп. услуги ----- */

const SERVICE_CALC_KEYS = ['fixed', 'per_kg', 'per_place', 'percent_goods', 'percent_delivery'];

export async function saveService(fd: FormData) {
  await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const calc = str(fd, 'calc_type');
  const value = str(fd, 'value') === '' ? 0 : num(fd, 'value');
  if (!name) fail(back, 'Укажите название услуги');
  if (!SERVICE_CALC_KEYS.includes(calc)) fail(back, 'Выберите, как считать услугу');
  if (!Number.isFinite(value) || value < 0) fail(back, 'Стоимость услуги — не меньше 0');
  if (calc.startsWith('percent') && value > 1000) fail(back, 'Процент слишком большой');
  const row = {
    name,
    description: str(fd, 'description') || null,
    calc_type: calc,
    value: round2(value),
    methods: splitList(str(fd, 'methods')),
    categories: splitList(str(fd, 'categories')),
    client_choice: fd.get('client_choice') === 'on',
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id ? await db().from('extra_services').update(row).eq('id', id) : await db().from('extra_services').insert(row);
  if (error) fail(back, 'Не удалось сохранить услугу');
  revalidatePath(back);
  revalidatePath('/shipments/new');
  done(back, id ? 'Услуга сохранена' : 'Услуга добавлена');
}

export async function deleteService(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) await db().from('extra_services').delete().eq('id', id);
  revalidatePath(PRICING);
  done(PRICING, 'Услуга удалена');
}

/* ----- Надбавки и скидки ----- */

const SURCHARGE_CALC_KEYS = ['fixed', 'percent', 'per_kg'];
const SURCHARGE_BASE_KEYS = ['delivery', 'commission', 'insurance', 'goods', 'services', 'total'];

export async function saveSurcharge(fd: FormData) {
  await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const kind = str(fd, 'kind');
  const calc = str(fd, 'calc_type');
  const base = str(fd, 'applies_to');
  const value = str(fd, 'value') === '' ? 0 : num(fd, 'value');
  const minKg = str(fd, 'min_kg') === '' ? 0 : num(fd, 'min_kg');
  const maxKg = optNum(fd, 'max_kg');
  if (!name) fail(back, 'Укажите название');
  if (!['surcharge', 'discount'].includes(kind)) fail(back, 'Выберите: надбавка или скидка');
  if (!SURCHARGE_CALC_KEYS.includes(calc)) fail(back, 'Выберите, как считать');
  if (!SURCHARGE_BASE_KEYS.includes(base)) fail(back, 'Выберите, к чему применяется');
  if (!Number.isFinite(value) || value < 0) fail(back, 'Размер — не меньше 0');
  if (calc === 'percent' && value > (kind === 'discount' ? 100 : 1000)) fail(back, kind === 'discount' ? 'Скидка не может быть больше 100%' : 'Процент слишком большой');
  if (!Number.isFinite(minKg) || minKg < 0) fail(back, 'Вес «от» — не меньше 0');
  if (maxKg != null && (!Number.isFinite(maxKg) || maxKg <= minKg)) fail(back, 'Вес «до» должен быть больше веса «от»');
  const row = {
    name,
    kind,
    calc_type: calc,
    value: round2(value),
    applies_to: base,
    methods: splitList(str(fd, 'methods')),
    categories: splitList(str(fd, 'categories')),
    min_kg: minKg,
    max_kg: maxKg,
    auto_apply: fd.get('auto_apply') === 'on',
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id ? await db().from('surcharge_rules').update(row).eq('id', id) : await db().from('surcharge_rules').insert(row);
  if (error) fail(back, 'Не удалось сохранить правило');
  revalidatePath(back);
  done(back, id ? 'Сохранено' : 'Добавлено');
}

export async function deleteSurcharge(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) await db().from('surcharge_rules').delete().eq('id', id);
  revalidatePath(PRICING);
  done(PRICING, 'Удалено');
}

/* ======================= Уровни лояльности (страница /admin/settings) ======================= */

export async function saveTier(fd: FormData) {
  await requireAdmin();
  const back = '/admin/settings';
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const from = str(fd, 'from_rub') === '' ? 0 : num(fd, 'from_rub');
  const pct = str(fd, 'pct') === '' ? 0 : num(fd, 'pct');
  if (!name) fail(back, 'Укажите название уровня');
  if (!Number.isFinite(from) || from < 0) fail(back, 'Порог — не меньше 0');
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) fail(back, 'Кешбэк — от 0 до 100%');
  const row = { name, from_rub: round2(from), pct: round2(pct), active: fd.get('active') === 'on', sort: sortOf(fd) };
  const { error } = id ? await db().from('loyalty_tiers').update(row).eq('id', id) : await db().from('loyalty_tiers').insert(row);
  if (error) fail(back, 'Не удалось сохранить уровень');
  revalidatePath('/', 'layout');
  done(back, id ? 'Уровень сохранён' : 'Уровень добавлен');
}

export async function deleteTier(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) await db().from('loyalty_tiers').delete().eq('id', id);
  revalidatePath('/', 'layout');
  done('/admin/settings', 'Уровень удалён');
}
