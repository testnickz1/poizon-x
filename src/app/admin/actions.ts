'use server';
import { positions } from '@/lib/positions';
import { pricing, calculate, lockInfo, membership, shipmentContext } from '@/lib/quotes';
import { shippingDiscount } from '@/lib/benefits';
import { deliveryCost } from '@/lib/pricing';

import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { db, User } from '@/lib/db';
import { requireStaff, requireAdmin } from '@/lib/auth';
import { applyTx, InsufficientFunds } from '@/lib/ledger';
import { done, fail, num, str } from '@/lib/forms';
import { notify } from '@/lib/notify';
import { uploadPhotos } from '@/lib/upload';
import { getSettings } from '@/lib/settings';
import { ORDER_STATUS, SHIPMENT_STATUS, kg, money } from '@/lib/format';
import { parseClientCode, clientCode, PREFIX } from '@/lib/config';
import { generateTrack } from '@/lib/track';
import { verifyLines } from '@/lib/verifyLines';
import { isPerkLine, perkLinesFor } from '@/lib/perks';
import { grantCase, loadUsablePerks } from '@/lib/cases';
import { sanitizeLines, sumLines, splitList, type CalcContext, type ExtraService, type Line, type SurchargeRule } from '@/lib/extras';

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
  const { data: o } = await db().from('orders').select('*').eq('id', id).maybeSingle();
  if (!o || !['new', 'priced'].includes(o.status)) fail(back, 'Заказ недоступен для расчёта');
  const data = await pricing(o.user_id);
  const req = o.px_request;
  const { data: v } =
    req && str(fd, 'variant_id')
      ? await db().from('px_catalog').select('*').eq('id', str(fd, 'variant_id')).eq('status', 'active').maybeSingle()
      : { data: null };
  if (str(fd, 'variant_id') && (!v || !v.price)) fail(back, 'Уточните вариант и цену');
  const price = Number(v?.price ?? num(fd, 'price_cny'));
  if (!Number.isFinite(price) || price !== round2(price)) fail(back, 'Цена указывается до сотых');
  const currency = v?.currency ?? req?.currency ?? 'CNY';
  const rate = currency === 'RUB' ? 1 : data.config.rate;
  const title = v ? [v.brand, v.model, v.color, v.sku, v.size].filter(Boolean).join(' ') : str(fd, 'title');
  const rule = [v?.rule_id, v?.model_rule].map((id) => data.config.rules.find((x) => x.id === id)).find(Boolean);
  const weightKg = num(fd, 'weight');
  const covered = fd.has('covered') && data.s.px_cover;
  const handling = num(fd, 'handling');
  if (!covered) fail(back, 'Проверка менеджера: подтвердите страхование полной стоимости до выкупа');
  if (v?.tariffs?.length && !v.tariffs.includes(req?.tariffId)) fail(back, 'Тариф недоступен для модели');
  const others = positions(fd);
  if (
    others.length !== (req?.others ?? []).length ||
    others.some((x, i) => x.url !== req.others[i].url || x.qty !== req.others[i].qty)
  )
    fail(back, 'Изменился состав заказа');
  let calc;
  try {
    calc = calculate(
      data,
      {
        priceCny: price,
        qty: o.qty,
        currency,
        category: v?.category || str(fd, 'category'),
        weightKg,
        tariffId: req?.tariffId,
        override: rule,
      },
      covered,
      handling,
      others,
      req?.selection,
    );
  } catch {
    fail(back, 'Проверьте стоимость и вес');
  }
  const { selected: q, e, terms } = calc;
  if (e.commissionPerKg && (!weightKg || others.length)) fail(back, 'Для комиссии нужен вес');
  const actual = num(fd, 'actual');
  if (!Number.isFinite(actual) || actual < 0 || (req && actual === 0)) fail(back, 'Проверьте расходы');
  if (req && round2(q.total - actual) < data.s.px_margin) q.review.push('Отрицательная или недостаточная маржа');
  if (req && q.review.length && !(staff.role === 'admin' && str(fd, 'review')))
    fail(back, q.review.join(' · ') + ' — требуется решение администратора');
  const total = req ? q.total : e.goods;
  const snapshot = req
    ? {
        ...lockInfo(data.period),
        ...q,
        serviceIds: calc.lines.map((l) => l.id),
        others,
        goods: e.goods,
        covered,
        handling,
        actual,
        author: staff.id,
        rule: e.commissionRule,
        rate: data.config.rate,
        estimate: calc.options.find((x) => x.code === q.code)?.delivery,
        weightKg,
        tariff: e.tariffName,
        currency,
        unitPrice: price,
        variant: v?.id,
        allowedServices: v?.services,
        allowedTariffs: v?.tariffs,
        decision: str(fd, 'review'),
        terms,
      }
    : null;
  const { data: upd } = await db()
    .from('orders')
    .update({
      title: title || null,
      price_cny: currency === 'CNY' ? price : null,
      px_quote: snapshot,
      rate,
      service_fee: req ? q.fees : 0,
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

  await notify(
    o.user_id,
    `Заказ #${o.no} рассчитан: ${money(total)}. ${req ? 'Товары ' + money(e.goods) + ' · сборы ' + money(q.fees) + ' · доплата в составе сборов ' + money(q.extra) + ' · доставка отдельно. ' : ''}Оплатите в приложении`,
    `/orders/${id}`,
  );
  revalidatePath('/admin/orders');
  revalidatePath(back);
  done(back, `Рассчитано: ${money(total)}. Клиент уведомлён`);
}

async function ensureParcel(
  order: { id: string; user_id: string; title: string | null; url: string },
  patch: Record<string, unknown>,
) {
  const { data: p } = await db().from('parcels').select('id').eq('order_id', order.id).maybeSingle();
  if (p) {
    await db().from('parcels').update(patch).eq('id', p.id);
  } else {
    await db()
      .from('parcels')
      .insert({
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
  if (!ORDER_STATUS[status] || status === 'new' || status === 'priced')
    fail(back, 'Недопустимый статус. Расчёт делается формой выше.');

  const { data: o } = await db().from('orders').select('*').eq('id', id).maybeSingle();
  if (!o) fail(back, 'Заказ не найден');
  if (o.status === 'cancelled') fail(back, 'Заказ отменён — статус менять нельзя');
  if (status === 'cancelled' && o.status === 'at_warehouse') fail(back, 'Товар уже на складе — отменить заказ нельзя');

  if (status === 'cancelled') return cancelPaid(fd, false, staff.id, o.user_id, back);
  if (o.px_request && (!o.px_quote?.covered || ['new', 'priced'].includes(o.status)))
    fail(back, 'Нужны покрытие и подтверждённая оплата');
  if (
    (['purchased', 'to_warehouse'].includes(status) ||
      (status === 'at_warehouse' && !['purchased', 'to_warehouse', 'at_warehouse'].includes(o.status))) &&
    (!fd.has('verify_cover') || !(await getSettings()).px_cover)
  )
    fail(back, 'Проверьте покрытие перед выкупом');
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
  let warn = '';

  if (status === 'to_warehouse' || status === 'at_warehouse') {
    // Трек: введённый вручную → уже сохранённый у посылки → сгенерированный. Заданный ранее трек не затираем.
    const { data: existing } = await db().from('parcels').select('track').eq('order_id', id).maybeSingle();
    trackUsed = track || existing?.track || generateTrack(`${PREFIX}${o.no}`);
    text += `\nТрек: ${trackUsed}`;
  }

  if (status === 'to_warehouse') {
    await ensureParcel(o, { status: 'incoming', track: trackUsed });
  } else if (status === 'at_warehouse') {
    await ensureParcel(o, {
      status: 'in_stock',
      weight_kg: weight,
      photo_urls: [...(o.photo_urls ?? []), ...photos],
      arrived_at: now(),
      track: trackUsed,
    });
    // Кешбэк от стоимости товара, уровень и рефералы (одной транзакцией в SQL)
    if ((await awardOrder(id, staff.id)) === 'error')
      warn = ' · ВНИМАНИЕ: кешбэк и рефералы не начислены, сохраните статус «На складе» ещё раз';
  }

  await notify(o.user_id, text, `/orders/${id}`);
  revalidatePath('/admin/orders');
  revalidatePath('/admin/parcels');
  revalidatePath(back);
  done(back, (trackUsed ? `Статус обновлён · трек ${trackUsed}` : 'Статус обновлён') + warn);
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
  let awardWarn = '';
  if (photos.length)
    await db()
      .from('parcels')
      .update({ photo_urls: [...(p.photo_urls ?? []), ...photos] })
      .eq('id', id);

  if (p.order_id) {
    const { data: o } = await db().from('orders').select('photo_urls,status').eq('id', p.order_id).maybeSingle();
    if (o && o.status !== 'cancelled') {
      await db()
        .from('orders')
        .update({ status: 'at_warehouse', photo_urls: [...(o.photo_urls ?? []), ...photos], updated_at: now() })
        .eq('id', p.order_id);
      // Кешбэк от стоимости товара, уровень и рефералы (одной транзакцией в SQL)
      if ((await awardOrder(p.order_id, staff.id)) === 'error')
        awardWarn = ' · ВНИМАНИЕ: кешбэк по заказу не начислен, откройте заказ и сохраните статус «На складе» ещё раз';
    }
  }

  await notify(p.user_id, `Посылка принята: ${p.title || 'без названия'} · ${kg(weight)}. Фото уже в приложении`, '/warehouse');
  revalidatePath('/admin/parcels');
  done(back, `Посылка принята · ${kg(weight)}${awardWarn}`);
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

  await db()
    .from('parcels')
    .insert({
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

/** Стоимость товара (₽) и число мест по заказам, из посылок которых собрано отправление. */
async function cancelPaid(fd: FormData, shipping: boolean, staff: string, user: string, back: string) {
  const { data, error } = await db().rpc('px_cancel', { staff, shipping, ref_id: str(fd, 'id'), incurred: num(fd, 'incurred') });
  if (error) fail(back, 'Отмена не выполнена. Проверьте расходы и статус');
  await notify(user, 'Отмена. Возвращено ' + money(data), back.replace('/admin', ''));
  revalidatePath('/', 'layout');
  done(back, 'Отменено');
}
const toService = (x: Record<string, unknown>): ExtraService => ({
  id: String(x.id),
  name: String(x.name),
  description: (x.description as string | null) ?? null,
  calc_type: x.calc_type as ExtraService['calc_type'],
  value: Number(x.value),
  methods: (x.methods as string[] | null) ?? [],
  categories: (x.categories as string[] | null) ?? [],
  client_choice: !!x.client_choice,
});
const toSurcharge = (x: Record<string, unknown>): SurchargeRule => ({
  id: String(x.id),
  name: String(x.name),
  kind: x.kind as SurchargeRule['kind'],
  calc_type: x.calc_type as SurchargeRule['calc_type'],
  value: Number(x.value),
  applies_to: x.applies_to as SurchargeRule['applies_to'],
  methods: (x.methods as string[] | null) ?? [],
  categories: (x.categories as string[] | null) ?? [],
  min_kg: Number(x.min_kg),
  max_kg: x.max_kg == null ? null : Number(x.max_kg),
  auto_apply: !!x.auto_apply,
});

export async function calcShipment(fd: FormData) {
  const staff = await requireStaff();
  const id = str(fd, 'id');
  const back = `/admin/shipments/${id}`;
  const weight = num(fd, 'weight');
  let delivery = numOrZero(fd, 'delivery');
  let insurance = numOrZero(fd, 'insurance');
  let commission = numOrZero(fd, 'commission');
  if (!(weight > 0) || weight > 100000) fail(back, 'Укажите вес (больше 0)');
  if (![delivery, insurance, commission].every((v) => Number.isFinite(v) && v >= 0 && v <= 1_000_000)) {
    fail(back, 'Суммы доставки, страховки и комиссии — от 0 до 1 000 000 ₽');
  }

  // Услуги, надбавки, скидки и ручная корректировка приходят списком строк (JSON из формы расчёта)
  let rawLines: Line[] = [];
  try {
    rawLines = sanitizeLines(JSON.parse(str(fd, 'lines') || '[]'));
  } catch {
    fail(back, 'Не удалось разобрать услуги и надбавки. Обновите страницу и повторите');
  }
  // Строки призов из кейсов добавляет только сервер (ниже), из формы они не принимаются
  rawLines = rawLines.filter((l) => !isPerkLine(l) && l.name !== 'X BLACK · доставка');

  const { data: sh } = await db().from('shipments').select('id,method,status,user_id,requested_services').eq('id', id).maybeSingle();
  if (!sh) fail(back, 'Отправление не найдено');
  if (sh.status !== 'requested' && sh.status !== 'priced') fail(back, 'Отправление уже оплачено или отменено — пересчитать нельзя');

  const category = str(fd, 'category');
  const [context, { data: svcRows }, { data: ruleRows }, { data: prevRows }, settings] = await Promise.all([
    shipmentContext(id),
    db().from('extra_services').select('*').eq('active', true),
    db().from('surcharge_rules').select('*').eq('active', true),
    db().from('shipment_lines').select('kind,ref_id,name,amount,note').eq('shipment_id', id),
    getSettings(),
  ]);
  const { serviceBase, places, modern, onlyModern, estimated } = context;
  const period = await membership(sh.user_id);
  if (!svcRows || !ruleRows || !prevRows) fail(back, 'Не загружены тарифы');
  if (onlyModern) {
    commission = 0;
    insurance = 0;
  } else if (modern.length && insurance > round2((context.goodsRub * settings.insurance_percent) / 100))
    fail(back, 'Страховка применима только к неоплаченным сборам');
  if (modern.length) {
    const { data: tariff } = await db()
      .from('delivery_tariffs')
      .select('*')
      .eq('client_rub', true)
      .eq('active', true)
      .eq('name', sh.method)
      .maybeSingle();
    if (!tariff) fail(back, 'Нужен действующий тариф в рублях');
    if (modern.some((o) => o.px_quote.allowedTariffs?.length && !o.px_quote.allowedTariffs.includes(tariff.id)))
      fail(back, 'Тариф недоступен для этой модели');
    delivery = deliveryCost(tariff, weight);
    if (
      rawLines.some(
        (l) =>
          l.kind === 'service' &&
          modern.some((o) => o.px_quote.allowedServices?.length && !o.px_quote.allowedServices.includes(l.ref_id)),
      )
    )
      fail(back, 'Услуга недоступна для модели');
  }
  for (const svc of svcRows) {
    if (period && svc.included?.includes(period.plan.code)) svc.value = 0;
    if (
      svc.client_choice &&
      rawLines.some((l) => l.kind === 'service' && l.ref_id === svc.id) &&
      !sh.requested_services?.includes(svc.id)
    )
      fail(back, 'Клиент не выбирал услугу ' + svc.name);
  }
  const ctx: CalcContext = {
    weight,
    places,
    goodsRub: serviceBase,
    delivery: round2(delivery),
    commission: round2(commission),
    insurance: round2(insurance),
  };
  const checked = verifyLines({
    lines: rawLines,
    services: (svcRows ?? []).map(toService),
    rules: (ruleRows ?? []).map(toSurcharge),
    previous: (prevRows ?? []).map((p) => ({
      kind: p.kind,
      ref_id: p.ref_id ?? null,
      name: p.name,
      amount: Number(p.amount),
      note: p.note ?? null,
    })),
    method: sh.method ?? '',
    category,
    ctx,
    maxManagerDiscountPct: staff.role === 'admin' ? null : settings.manager_max_discount_pct,
  });
  if ('error' in checked) fail(back, checked.error);

  // Призы клиента из кейсов (бесплатная обработка, доставка, страховка, подарок) применяются автоматически
  const perks = await loadUsablePerks(sh.user_id, id);
  const beforePerks = round2(delivery + insurance + commission + sumLines(checked.lines));
  const applied = perkLinesFor(perks, { weight, delivery, commission, insurance }, sh.method ?? '', beforePerks);
  const lines = [...checked.lines, ...applied.lines];

  const freeDelivery = perks.some((p) => p.kind === 'free_delivery' && applied.ids.includes(p.id));
  const k =
    period && !freeDelivery && modern.some((o) => o.px_quote.period === period.id && o.px_quote.eligible)
      ? shippingDiscount(delivery, period.remaining, period.used, period.plan)
      : 0;
  if (k) lines.push({ kind: 'discount', ref_id: null, name: 'X BLACK · доставка', amount: -k, note: null });
  const snapshot =
    modern.length || period
      ? {
          ...lockInfo(period),
          fees: 0,
          x: 0,
          k,
          spent: k,
          estimated,
          delta: estimated === null ? null : round2(delivery - k - estimated),
          author: staff.id,
        }
      : null;
  const extras = sumLines(lines);
  const cost = round2(delivery + insurance + commission + extras);
  if (!(cost > 0) || cost > 10_000_000) fail(back, 'Итоговая стоимость должна быть больше 0 и не больше 10 000 000 ₽');
  const ruleId = str(fd, 'rule_id');

  // Итог и строки чека сохраняются одной транзакцией: цена и чек не могут разойтись
  const { data: res, error } = await db().rpc('save_shipment_calc', {
    p_id: id,
    p_fields: {
      weight,
      delivery: round2(delivery),
      insurance: round2(insurance),
      commission: round2(commission),
      extras,
      category,
      rule_id: UUID_RE.test(ruleId) ? ruleId : '',
      cost,
      perks: applied.ids,
      quote: snapshot,
    },
    p_lines: lines,
    p_staff: staff.id,
  });
  if (error) {
    console.error('save_shipment_calc failed', error);
    fail(back, 'Не удалось сохранить расчёт. Проверьте данные и повторите');
  }
  const s = res as { id: string; no: number; user_id: string } | null;
  if (!s) fail(back, 'Отправление уже оплачено или отменено — пересчитать нельзя');

  const lineText = lines.map((l) => `\n• ${l.name}: ${l.amount < 0 ? '−' : '+'}${money(Math.abs(l.amount))}`).join('');
  await notify(
    s.user_id,
    `Отправление #${s.no} рассчитано: ${kg(weight)}${snapshot?.delta != null ? ' · изменение доставки ' + money(snapshot.delta) : ''}\nДоставка ${money(delivery)} · страховка ${money(insurance)} · комиссия ${money(commission)}${lineText}\nИтого ${money(cost)}. Оплатите в приложении`,
    `/shipments/${id}`,
  );
  revalidatePath('/admin/shipments');
  revalidatePath(back);
  done(back, `Расчёт сохранён: ${money(cost)}. Клиент уведомлён`);
}

/**
 * При «Получено» копим вес отправленного (один раз и атомарно, в SQL). Кешбэк и рефералы считаются от стоимости ТОВАРА
 * и начисляются, когда заказ приехал на склад (см. awardOrder).
 */
async function awardDelivery(shipment: { id: string }) {
  const { error } = await db().rpc('count_shipment_weight', { p_shipment: shipment.id });
  if (error) console.error('count_shipment_weight failed', error);
}

type AwardResult = {
  skipped: boolean;
  no?: number;
  user_id?: string;
  referred_by?: string | null;
  pct?: number;
  cashback?: number;
  tier_before?: string | null;
  tier_after?: string | null;
  friend_bonus?: number;
  referrer_amount?: number;
};

/**
 * Заказ приехал на склад. Всё начисление (кешбэк по уровню от стоимости товара, рост суммы выкупа, бонус другу и процент
 * пригласившему) выполняет SQL-функция award_order ОДНОЙ транзакцией: каждый оплаченный заказ учитывается один раз,
 * а при сбое откатывается всё, включая отметку, поэтому операцию можно повторить.
 * Возвращает 'error', если начислить не удалось (статус заказа при этом уже сменён).
 */
async function awardOrder(orderId: string, staffId: string): Promise<'ok' | 'skipped' | 'error'> {
  const { data, error } = await db().rpc('award_order', { p_order: orderId, p_by: staffId });
  if (error) {
    console.error('award_order failed', error);
    return 'error';
  }
  const r = data as AwardResult | null;
  if (!r || r.skipped || !r.user_id) return 'skipped';

  if ((r.cashback ?? 0) > 0) {
    await notify(
      r.user_id,
      `Кешбэк ${money(r.cashback ?? 0)} (${r.pct}% от стоимости товара) за заказ #${r.no} зачислен на баланс`,
      '/more/balance',
    );
  }
  if (r.tier_after && r.tier_after !== r.tier_before) {
    await notify(r.user_id, `Новый уровень: «${r.tier_after}»`, '/more/referral');
  }
  if ((r.friend_bonus ?? 0) > 0) {
    await notify(r.user_id, `Приветственный бонус за приглашение: +${money(r.friend_bonus ?? 0)}`, '/more/balance');
  }
  if ((r.referrer_amount ?? 0) > 0 && r.referred_by) {
    await notify(r.referred_by, `Заказ вашего друга выкуплен: вам +${money(r.referrer_amount ?? 0)}`, '/more/balance');
  }
  return 'ok';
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

  if (status === 'cancelled') return cancelPaid(fd, true, staff.id, s.user_id, back);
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

  if (['sent', 'in_transit', 'arrived', 'delivered'].includes(status)) {
    await db().from('parcels').update({ status: 'shipped' }).eq('shipment_id', id);
  }
  if (status === 'delivered') await awardDelivery({ id: s.id });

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

  // Правила для менеджера (админ не ограничен): свою заявку подтвердить нельзя, и сумму, отличную от заявленной, тоже
  const factRaw = num(fd, 'fact');
  if (approve && Number.isFinite(factRaw) && factRaw > 10_000_000) fail(back, 'Слишком большая сумма');
  if (staff.role !== 'admin') {
    const { data: cur } = await db().from('topups').select('user_id,amount').eq('id', id).maybeSingle();
    if (cur && cur.user_id === staff.id)
      fail(back, 'Свою заявку на пополнение подтвердить нельзя: её подтверждает другой сотрудник или админ');
    if (approve && cur && factRaw > 0 && Math.abs(factRaw - Number(cur.amount)) > 0.005) {
      fail(back, 'Сумму, отличную от заявленной, может зачислить только админ');
    }
  }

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
  // Ручное изменение баланса: только админ (менеджер не должен сам начислять деньги себе или знакомым)
  const staff = await requireAdmin();
  const id = str(fd, 'id');
  const back = `/admin/users/${id}`;
  const amount = num(fd, 'amount');
  const note = str(fd, 'note');
  if (!Number.isFinite(amount) || amount === 0) fail(back, 'Укажите сумму (+ или −)');
  if (Math.abs(amount) > 10_000_000) fail(back, 'Слишком большая сумма');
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
  const actor = await requireAdmin();
  const back = '/admin/settings';
  if (
    num(fd, 'cny_rate') <= 0 ||
    num(fd, 'cny_rate') > 100000 ||
    num(fd, 'px_factor') !== round2(num(fd, 'px_factor')) ||
    num(fd, 'px_factor') < 1 ||
    num(fd, 'px_factor') > 10 ||
    num(fd, 'px_insurance') > 100 ||
    num(fd, 'insurance_percent') > 100
  )
    fail(back, 'Проверьте курс, страховку и коэффициент');
  const numbers = [
    'px_factor',
    'px_insurance',
    'px_margin',
    'px_purchase',
    'px_handling',
    'cny_rate',
    'service_fee',
    'referral_bonus',
    'referral_percent',
    'referral_months',
    'manager_max_discount_pct',
    'insurance_percent',
  ];
  if (num(fd, 'referral_percent') > 100) fail(back, 'Реферальный процент не может быть больше 100');
  if (num(fd, 'manager_max_discount_pct') > 100) fail(back, 'Лимит скидки менеджера не может быть больше 100%');
  if (!Number.isInteger(num(fd, 'referral_months'))) fail(back, 'Срок в месяцах — целое число (0 — без ограничения)');
  const texts = ['warehouse_address', 'topup_instructions'];
  const rows: { key: string; value: unknown }[] = [];
  rows.push({ key: 'px_cover', value: fd.has('px_cover') });
  for (const k of numbers) {
    const v = num(fd, k);
    if (!Number.isFinite(v) || v < 0) fail(back, `Некорректное значение: ${k}`);
    rows.push({ key: k, value: v });
  }
  for (const k of texts) rows.push({ key: k, value: String(fd.get(k) ?? '').trim() });
  const { error } = await db()
    .from('settings')
    .upsert(
      rows.map((r) => ({ ...r, px_author: actor.id })),
      { onConflict: 'key' },
    );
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
  const actor = await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const value = num(fd, 'value');
  const feeType = str(fd, 'fee_type');
  if (!name) fail(back, 'Укажите название правила');
  if (!FEE_TYPE_KEYS.includes(feeType)) fail(back, 'Выберите тип комиссии');
  if (!Number.isFinite(value) || value < 0) fail(back, 'Укажите размер комиссии');
  if (feeType === 'percent' && value > 100) fail(back, 'Процент не может быть больше 100');

  if (!Number.isFinite(num(fd, 'minimum')) || num(fd, 'minimum') < 0) fail(back, 'Проверьте минимум комиссии');
  const row = {
    px_author: actor.id,
    name,
    category: str(fd, 'category') || null,
    min_kg: 0, // вес в правилах комиссии не используется
    max_kg: null,
    fee_type: feeType,
    minimum: num(fd, 'minimum'),
    unit: str(fd, 'unit') || 'order',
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
  const actor = await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('commission_rules').update({ active: false, px_author: actor.id }).eq('id', id);
    if (error) fail(PRICING, 'Не удалось удалить правило');
  }
  revalidatePath(PRICING);
  done(PRICING, 'Правило отключено');
}

/* ----- Виды доставки (тарифы) ----- */

export async function saveTariff(fd: FormData) {
  const actor = await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const perKg = num(fd, 'per_kg');
  const minRaw = str(fd, 'min_cost');
  const minCost = minRaw === '' ? 0 : num(fd, 'min_cost');
  if (!name) fail(back, 'Укажите название вида доставки');
  if (fd.has('client_rub') && !(perKg > 0)) fail(back, 'Клиентская ставка должна быть положительной');
  if (!Number.isFinite(perKg) || perKg < 0) fail(back, 'Укажите стоимость за 1 кг');
  if (!Number.isFinite(minCost) || minCost < 0) fail(back, 'Минимальная стоимость — не меньше 0');
  const row = {
    px_author: actor.id,
    name,
    days: str(fd, 'days') || null,
    description: str(fd, 'description') || null,
    per_kg: round2(perKg),
    client_rub: fd.has('client_rub'),
    min_cost: round2(minCost),
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id
    ? await db().from('delivery_tariffs').update(row).eq('id', id)
    : await db().from('delivery_tariffs').insert(row);
  if (error) fail(back, 'Не удалось сохранить вид доставки');
  revalidatePath(back);
  revalidatePath('/shipments/new');
  done(back, id ? 'Вид доставки сохранён' : 'Вид доставки добавлен');
}

export async function deleteTariff(fd: FormData) {
  const actor = await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('delivery_tariffs').update({ active: false, px_author: actor.id }).eq('id', id);
    if (error) fail(PRICING, 'Не удалось удалить вид доставки');
  }
  revalidatePath(PRICING);
  revalidatePath('/shipments/new');
  done(PRICING, 'Вид доставки отключён');
}

/* ----- Доп. услуги ----- */

const SERVICE_CALC_KEYS = ['fixed', 'per_kg', 'per_place', 'percent_goods', 'percent_delivery'];

export async function saveService(fd: FormData) {
  const actor = await requireAdmin();
  const back = PRICING;
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  const calc = str(fd, 'calc_type');
  const value = str(fd, 'value') === '' ? 0 : num(fd, 'value');
  if (!name) fail(back, 'Укажите название услуги');
  if (!Number.isFinite(num(fd, 'cost')) || num(fd, 'cost') < 0) fail(back, 'Себестоимость не может быть отрицательной');
  if (!SERVICE_CALC_KEYS.includes(calc)) fail(back, 'Выберите, как считать услугу');
  if (!Number.isFinite(value) || value < 0) fail(back, 'Стоимость услуги — не меньше 0');
  if (calc.startsWith('percent') && value > 1000) fail(back, 'Процент слишком большой');
  const row = {
    px_author: actor.id,
    name,
    description: str(fd, 'description') || null,
    calc_type: calc,
    value: round2(value),
    methods: splitList(str(fd, 'methods')),
    categories: splitList(str(fd, 'categories')),
    included: fd
      .getAll('included')
      .map(String)
      .filter((x) => ['LITE', 'PLUS', 'BLACK'].includes(x)),
    cost: optNum(fd, 'cost'),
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
  const actor = await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('extra_services').update({ active: false, px_author: actor.id }).eq('id', id);
    if (error) fail(PRICING, 'Не удалось удалить услугу');
  }
  revalidatePath(PRICING);
  revalidatePath('/shipments/new');
  done(PRICING, 'Услуга отключена');
}

/* ----- Надбавки и скидки ----- */

const SURCHARGE_CALC_KEYS = ['fixed', 'percent', 'per_kg'];
const SURCHARGE_BASE_KEYS = ['delivery', 'commission', 'insurance', 'goods', 'services', 'total'];

export async function saveSurcharge(fd: FormData) {
  const actor = await requireAdmin();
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
  if (calc === 'percent' && value > (kind === 'discount' ? 100 : 1000))
    fail(back, kind === 'discount' ? 'Скидка не может быть больше 100%' : 'Процент слишком большой');
  if (!Number.isFinite(minKg) || minKg < 0) fail(back, 'Вес «от» — не меньше 0');
  if (maxKg != null && (!Number.isFinite(maxKg) || maxKg <= minKg)) fail(back, 'Вес «до» должен быть больше веса «от»');
  const row = {
    px_author: actor.id,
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
  const actor = await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('surcharge_rules').update({ active: false, px_author: actor.id }).eq('id', id);
    if (error) fail(PRICING, 'Не удалось удалить');
  }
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
  if (error)
    fail(
      back,
      error.code === '23505'
        ? 'Уровень с таким порогом уже есть. Измените порог или выключите другой уровень'
        : 'Не удалось сохранить уровень',
    );
  revalidatePath('/', 'layout');
  done(back, id ? 'Уровень сохранён' : 'Уровень добавлен');
}

export async function deleteTier(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('loyalty_tiers').delete().eq('id', id);
    if (error) fail('/admin/settings', 'Не удалось удалить уровень');
  }
  revalidatePath('/', 'layout');
  done('/admin/settings', 'Уровень удалён');
}

/* ======================= Кейсы с призами (страница /admin/cases) ======================= */

const CASES = '/admin/cases';
const CASE_GRANT_ON = ['register', 'first_order', 'orders_count', 'referral', 'event', 'manual'];
const PRIZE_KINDS_DB = ['money', 'free_processing', 'free_delivery', 'free_insurance', 'gift'];

export async function saveCasesSettings(fd: FormData) {
  await requireAdmin();
  const mode = str(fd, 'mode');
  if (!['off', 'admins', 'all'].includes(mode)) fail(CASES, 'Недопустимый режим выдачи');
  const { error } = await db()
    .from('settings')
    .upsert(
      [
        { key: 'cases_mode', value: mode },
        { key: 'cases_require_telegram', value: fd.get('require_telegram') === 'on' },
      ],
      { onConflict: 'key' },
    );
  if (error) fail(CASES, 'Не удалось сохранить настройки кейсов');
  revalidatePath('/', 'layout');
  done(CASES, 'Настройки кейсов сохранены');
}

export async function saveCase(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  const name = str(fd, 'name').slice(0, 100);
  const description = str(fd, 'description').slice(0, 500) || null;
  const perkDays = Math.floor(num(fd, 'perk_days'));
  if (!name) fail(CASES, 'Укажите название кейса');
  if (!Number.isFinite(perkDays) || perkDays < 1 || perkDays > 3650) fail(CASES, 'Срок призов — от 1 до 3650 дней');
  const row = {
    name,
    description,
    perk_days: perkDays,
    one_per_telegram: fd.get('one_per_telegram') === 'on',
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  if (id) {
    const { error } = await db().from('reward_cases').update(row).eq('id', id);
    if (error) fail(CASES, 'Не удалось сохранить кейс');
  } else {
    const code = str(fd, 'code').toLowerCase();
    const grantOn = str(fd, 'grant_on');
    if (!/^[a-z0-9_-]{2,30}$/.test(code)) fail(CASES, 'Код кейса — латиница, цифры, «-» и «_», от 2 до 30 символов');
    if (!CASE_GRANT_ON.includes(grantOn)) fail(CASES, 'Недопустимое условие выдачи');
    const { error } = await db()
      .from('reward_cases')
      .insert({ ...row, code, grant_on: grantOn });
    if (error) fail(CASES, error.code === '23505' ? 'Кейс с таким кодом уже есть' : 'Не удалось создать кейс');
  }
  revalidatePath(CASES);
  done(CASES, id ? 'Кейс сохранён' : 'Кейс создан');
}

export async function savePrize(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  const caseId = str(fd, 'case_id');
  const name = str(fd, 'name').slice(0, 100);
  const kind = str(fd, 'kind');
  const weight = str(fd, 'weight') === '' ? 0 : num(fd, 'weight');
  const amount = str(fd, 'amount') === '' ? 0 : num(fd, 'amount');
  if (!UUID_RE.test(caseId)) fail(CASES, 'Кейс не найден');
  if (!name) fail(CASES, 'Укажите название приза');
  if (!PRIZE_KINDS_DB.includes(kind)) fail(CASES, 'Недопустимый вид приза');
  if (!Number.isFinite(weight) || weight < 0 || weight > 100000) fail(CASES, 'Вес (вероятность) — от 0 до 100 000');
  if (kind === 'money' && (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000))
    fail(CASES, 'Сумма денежного приза — от 1 до 1 000 000 ₽');

  let params: { methods?: string[]; max_kg?: number } = {};
  if (kind === 'free_delivery') {
    const maxKg = str(fd, 'max_kg') === '' ? 0 : num(fd, 'max_kg');
    if (!Number.isFinite(maxKg) || maxKg < 0 || maxKg > 100000) fail(CASES, 'Лимит веса — от 0 (без лимита) и больше');
    params = { methods: splitList(str(fd, 'methods')).slice(0, 10), max_kg: round2(maxKg) };
  }
  const row = {
    name,
    kind,
    amount: kind === 'money' ? round2(amount) : 0,
    params,
    weight: Math.round(weight * 1000) / 1000,
    active: fd.get('active') === 'on',
    sort: sortOf(fd),
  };
  const { error } = id
    ? await db().from('reward_prizes').update(row).eq('id', id)
    : await db()
        .from('reward_prizes')
        .insert({ ...row, case_id: caseId });
  if (error) fail(CASES, 'Не удалось сохранить приз');
  revalidatePath(CASES);
  done(CASES, id ? 'Приз сохранён' : 'Приз добавлен');
}

export async function deletePrize(fd: FormData) {
  await requireAdmin();
  const id = str(fd, 'id');
  if (id) {
    const { error } = await db().from('reward_prizes').delete().eq('id', id);
    if (error) fail(CASES, 'Не удалось удалить приз');
  }
  revalidatePath(CASES);
  done(CASES, 'Приз удалён (история открытий сохранилась)');
}

/** Выдать кейс вручную: себе (проверка дизайна) или клиенту по личному номеру. Каждая выдача — отдельный кейс. */
export async function grantCaseAction(fd: FormData) {
  const admin = await requireAdmin();
  const code = str(fd, 'code');
  const clientRaw = str(fd, 'client');
  let targetId = admin.id;
  if (clientRaw) {
    const no = parseClientCode(clientRaw);
    if (!no) fail(CASES, 'Некорректный номер клиента');
    const { data: t } = await db().from('users').select('id').eq('client_no', no).maybeSingle();
    if (!t) fail(CASES, 'Клиент с таким номером не найден');
    targetId = t.id;
  }
  const gid = await grantCase(targetId, code, `manual:${randomUUID()}`, admin.id);
  if (!gid) fail(CASES, 'Не удалось выдать: кейс не найден или выключен');
  if (targetId !== admin.id) await notify(targetId, '🎁 Вам доступен подарок: откройте кейс в приложении!', '/cases');
  revalidatePath(CASES);
  revalidatePath('/home');
  done(
    CASES,
    targetId === admin.id
      ? 'Кейс выдан вам: откройте его в «Ещё → Мои кейсы» или на главной'
      : 'Кейс выдан клиенту, он получил уведомление',
  );
}
