'use server';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { str, num, fail, done } from '@/lib/forms';
import { pricing, calculate } from '@/lib/quotes';
import { target } from '@/lib/benefits';
const back = '/admin/catalog';
export async function saveModel(f: FormData) {
  const u = await requireAdmin(),
    id = str(f, 'id');
  const row: Record<string, unknown> = { px_author: u.id, updated_at: new Date().toISOString() };
  for (const k of [
    'category',
    'brand',
    'model',
    'color',
    'sku',
    'grid',
    'size',
    'url',
    'photo',
    'dimensions',
    'currency',
    'rule_id',
    'model_rule',
    'status',
  ])
    row[k] = str(f, k) || null;
  for (const k of ['net', 'packed', 'actual', 'purchase', 'price']) {
    if (str(f, k) && (!Number.isFinite(num(f, k)) || num(f, k) < 0)) fail(back, 'Проверьте цену и вес');
    row[k] = str(f, k) ? num(f, k) : null;
  }
  for (const k of ['tariffs', 'services']) row[k] = f.getAll(k).map(String);
  for (const k of ['photo', 'url']) if (row[k] && !/^https:\/\//.test(str(f, k))) fail(back, 'Нужна ссылка HTTPS');
  if (!row.model || !row.brand || (row.status === 'active' && !row.price))
    fail(back, 'Заполните модель и бренд. Для активации укажите цену');
  const { error } = id ? await db().from('px_catalog').update(row).eq('id', id) : await db().from('px_catalog').insert(row);
  if (error) fail(back, 'Не удалось сохранить вариант');
  done(back, 'Сохранено');
}
export async function savePlan(f: FormData) {
  const u = await requireAdmin();
  const row: Record<string, unknown> = { px_author: u.id, features: str(f, 'features') };
  const pct = Number(str(f, 'cashback_pct').replace(',', '.'));
  if (!str(f, 'cashback_pct') || !Number.isFinite(pct) || pct < 0 || pct > 100)
    fail(back, 'Укажите кэшбэк от 0 до 100%');
  row.cashback_pct = pct;
  for (const k of ['price', 'low', 'high', 'budget', 'reserve', 'cap']) {
    if (!Number.isFinite(num(f, k)) || num(f, k) < 0 || num(f, k) > 1e8) fail(back, 'Проверьте значения');
    row[k] = k === 'high' && !str(f, k) ? null : num(f, k);
  }
  if (str(f, 'code') === 'BLACK') {
    row.budget = 0;
    row.low = 0;
    row.high = null;
  } else row.cap = 0;
  const { data } = await db()
    .from('px_plans')
    .update(row)
    .eq('code', str(f, 'code'))
    .eq('version', num(f, 'version'))
    .select('code')
    .maybeSingle();
  if (!data) fail(back, 'Проверьте диапазон и версию тарифа');
  done(back, 'Условия изменены для новых периодов');
}
export async function compare(f: FormData) {
  const u = await requireStaff();
  const data = await pricing(u.id);
  data.period = null;
  const override = ['rule_id', 'model_rule'].map((k) => data.config.rules.find((x) => x.id === str(f, k))).find(Boolean);
  try {
    const { options, e } = calculate(
      data,
      {
        qty: 1,
        category: str(f, 'category'),
        priceCny: num(f, 'price'),
        currency: str(f, 'currency') === 'RUB' ? 'RUB' : 'CNY',
        weightKg: num(f, 'actual') || num(f, 'packed'),
        tariffId: str(f, 'delivery'),
        override,
      },
      true,
      num(f, 'handling'),
    );
    return { options, target: target(e.goods) };
  } catch {
    return null;
  }
}
