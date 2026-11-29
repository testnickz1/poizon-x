import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { saveSettings } from '../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

export default async function AdminSettings({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const s = await getSettings();
  return (
    <div className="stack">
      <Title>Настройки</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />
      <div className="card small muted">
        Виды доставки, комиссия, доп. услуги, надбавки и скидки настраиваются в разделе{' '}
        <Link href="/admin/pricing" style={{ color: 'var(--accent)' }}>«Цены и услуги»</Link>.
      </div>
      <form action={saveSettings} className="card stack">
        <div className="inline-form">
          <label className="field"><span>Курс юаня, ₽</span><input type="number" step="0.0001" min="0" name="cny_rate" defaultValue={s.cny_rate} required /></label>
          <label className="field"><span>Стандартная комиссия, ₽ (если нет подходящего правила)</span><input type="number" step="1" min="0" name="service_fee" defaultValue={s.service_fee} required /></label>
          <label className="field"><span>Страховка, % от стоимости товара</span><input type="number" step="0.01" min="0" max="100" name="insurance_percent" defaultValue={s.insurance_percent} required /></label>
          <label className="field"><span>Реферальный бонус, ₽</span><input type="number" step="1" min="0" name="referral_bonus" defaultValue={s.referral_bonus} required /></label>
        </div>
        <label className="field">
          <span>Адрес склада ({'{CODE}'} — личный номер клиента; часть после пустой строки — подсказка)</span>
          <textarea name="warehouse_address" rows={8} defaultValue={s.warehouse_address} />
        </label>
        <label className="field">
          <span>Инструкция по пополнению</span>
          <textarea name="topup_instructions" rows={4} defaultValue={s.topup_instructions} />
        </label>
        <Submit>Сохранить</Submit>
      </form>
    </div>
  );
}
