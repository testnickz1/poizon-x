import { createClient, SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** Серверный клиент с service_role. Никогда не импортировать из клиентских компонентов. */
export function db(): SupabaseClient {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY не заданы');
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}

export type Role = 'client' | 'manager' | 'admin';

export type User = {
  id: string;
  client_no: number;
  name: string;
  email: string | null;
  password_hash: string | null;
  telegram_id: number | null;
  telegram_username: string | null;
  role: Role;
  balance: number;
  shipped_kg: number;
  spent_rub: number; // сумма выкупленных товаров, ₽ (по ней определяется уровень)
  referred_by: string | null;
  referral_bonus_paid: boolean;
  notify: boolean;
  email_verified_at: string | null; // когда подтверждена почта (null — не подтверждена)
  deleted_at: string | null; // аккаунт «удалён» пользователем (обезличен, войти нельзя)
  activation_required: boolean; // аккаунт создан по почте вне Telegram: войти можно только после подтверждения
  created_at: string;
};
