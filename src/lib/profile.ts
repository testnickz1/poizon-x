// Логика профиля и адресов: ОДНА на API-маршруты (/api/me, /api/addresses) и на экраны приложения.
import { db, User } from './db';
import { checkPassword, hashPassword } from './auth';
import { ACTIVE_ORDER_STATUSES, ACTIVE_SHIPMENT_STATUSES } from './format';

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; status?: number };

/* ---------------- Адреса ---------------- */

export type Address = { id: string; recipient: string; phone: string; city: string; address: string; created_at: string };
type AddressRow = Pick<Address, 'recipient' | 'phone' | 'city' | 'address'>;
const MAX_ADDRESSES = 20;
const cut = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

/** Проверка и очистка полей адреса. С partialOf можно прислать только изменяемые поля (остальные берутся из текущего адреса). */
export function parseAddress(raw: Record<string, unknown>, partialOf?: AddressRow): Result<{ row: AddressRow }> {
  const pick = (k: keyof AddressRow, n: number) => (raw[k] === undefined && partialOf ? partialOf[k] : cut(raw[k], n));
  const row = { recipient: pick('recipient', 100), phone: pick('phone', 30), city: pick('city', 100), address: pick('address', 500) };
  if (!row.recipient || !row.phone || !row.city || !row.address) {
    return { ok: false, error: 'Заполните все поля адреса: recipient, phone, city, address' };
  }
  return { ok: true, row };
}

const ADDR_FIELDS = 'id,recipient,phone,city,address,created_at';

export async function listAddresses(userId: string): Promise<Address[]> {
  const { data } = await db().from('addresses').select(ADDR_FIELDS).eq('user_id', userId).order('created_at');
  return (data ?? []) as Address[];
}

export async function getAddress(userId: string, id: string): Promise<Address | null> {
  const { data } = await db().from('addresses').select(ADDR_FIELDS).eq('id', id).eq('user_id', userId).maybeSingle();
  return (data as Address) ?? null;
}

export async function createAddress(userId: string, row: AddressRow): Promise<Result<{ address: Address }>> {
  const { count } = await db().from('addresses').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  if ((count ?? 0) >= MAX_ADDRESSES) return { ok: false, error: `Не больше ${MAX_ADDRESSES} адресов. Удалите ненужные`, status: 409 };
  const { data, error } = await db().from('addresses').insert({ ...row, user_id: userId }).select(ADDR_FIELDS).single();
  if (error || !data) return { ok: false, error: 'Не удалось сохранить адрес', status: 500 };
  return { ok: true, address: data as Address };
}

export async function updateAddress(userId: string, id: string, row: AddressRow): Promise<Address | null> {
  const { data } = await db().from('addresses').update(row).eq('id', id).eq('user_id', userId).select(ADDR_FIELDS).maybeSingle();
  return (data as Address) ?? null;
}

export async function removeAddress(userId: string, id: string): Promise<boolean> {
  const { data } = await db().from('addresses').delete().eq('id', id).eq('user_id', userId).select('id').maybeSingle();
  return Boolean(data);
}

/* ---------------- Профиль ---------------- */

/** Что отдаём наружу: без хеша пароля и служебных полей. */
export function publicProfile(u: User) {
  return {
    id: u.id,
    client_no: u.client_no,
    name: u.name,
    email: u.email,
    email_verified: Boolean(u.email_verified_at),
    telegram_linked: Boolean(u.telegram_id),
    telegram_username: u.telegram_username,
    role: u.role,
    balance: Number(u.balance),
    notify: u.notify,
    created_at: u.created_at,
  };
}

export async function updateName(userId: string, raw: unknown): Promise<Result> {
  const name = cut(raw, 100);
  if (!name) return { ok: false, error: 'Введите имя' };
  const { error } = await db().from('users').update({ name }).eq('id', userId);
  if (error) return { ok: false, error: 'Не удалось сохранить имя', status: 500 };
  return { ok: true };
}

export async function changePassword(user: User, current: string, next: string): Promise<Result> {
  if (!user.password_hash) return { ok: false, error: 'Пароль не задан: вы входите через Telegram' };
  if (next.length < 8 || next.length > 200) return { ok: false, error: 'Новый пароль: от 8 до 200 символов' };
  if (!(await checkPassword(current, user.password_hash))) return { ok: false, error: 'Текущий пароль неверный', status: 403 };
  const { error } = await db().from('users').update({ password_hash: await hashPassword(next) }).eq('id', user.id);
  if (error) return { ok: false, error: 'Не удалось сменить пароль', status: 500 };
  return { ok: true };
}

export const DELETE_WORD = 'УДАЛИТЬ';

/**
 * «Удаление» аккаунта = обезличивание. Заказы, отправления и проводки остаются для учёта (в базе они связаны с пользователем каскадом,
 * настоящее удаление стёрло бы бухгалтерию). Нельзя, пока на балансе есть деньги или есть активные заказы и отправления.
 */
export async function deleteAccount(user: User, input: { password?: string; confirm?: string }): Promise<Result> {
  if (user.role !== 'client') return { ok: false, error: 'Аккаунт сотрудника удаляет администратор', status: 403 };
  if (user.password_hash) {
    if (!(await checkPassword(String(input.password ?? ''), user.password_hash))) return { ok: false, error: 'Пароль неверный', status: 403 };
  } else if (String(input.confirm ?? '') !== DELETE_WORD) {
    return { ok: false, error: `Для подтверждения введите слово «${DELETE_WORD}»` };
  }
  if (Number(user.balance) > 0) return { ok: false, error: 'На балансе есть деньги. Обратитесь в поддержку, прежде чем удалять аккаунт', status: 409 };
  const [{ count: orders }, { count: shipments }] = await Promise.all([
    db().from('orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id).in('status', ACTIVE_ORDER_STATUSES),
    db().from('shipments').select('id', { count: 'exact', head: true }).eq('user_id', user.id).in('status', ACTIVE_SHIPMENT_STATUSES),
  ]);
  if ((orders ?? 0) > 0 || (shipments ?? 0) > 0) return { ok: false, error: 'Есть активные заказы или отправления. Дождитесь их завершения', status: 409 };

  await db().from('addresses').delete().eq('user_id', user.id);
  await db().from('email_codes').delete().eq('user_id', user.id);
  const { error } = await db()
    .from('users')
    .update({
      name: 'Удалённый аккаунт',
      email: null,
      password_hash: null,
      telegram_id: null,
      telegram_username: null,
      notify: false,
      email_verified_at: null,
      activation_required: false,
      deleted_at: new Date().toISOString(),
    })
    .eq('id', user.id);
  if (error) return { ok: false, error: 'Не удалось удалить аккаунт', status: 500 };
  return { ok: true };
}
