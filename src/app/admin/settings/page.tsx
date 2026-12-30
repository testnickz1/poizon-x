import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { db } from '@/lib/db';
import { saveSettings, saveTier, deleteTier } from '../actions';
import { SettingsPreview } from '../catalog/Preview';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

type TierRow = { id: string; name: string; from_rub: number; pct: number; active: boolean; sort: number };

function TierForm({ t }: { t?: TierRow }) {
  return (
    <form action={saveTier} className="card stack">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="inline-form">
        <label className="field">
          <span>Название уровня</span>
          <input type="text" name="name" defaultValue={t?.name ?? ''} required placeholder="Например: Комфорт" />
        </label>
        <label className="field">
          <span>От суммы выкупа, ₽</span>
          <input type="number" step="1" min="0" name="from_rub" defaultValue={t ? Number(t.from_rub) : 0} required />
        </label>
        <label className="field">
          <span>Прежний кэшбэк, %</span>
          <input type="number" step="0.01" min="0" max="100" name="pct" defaultValue={t ? Number(t.pct) : 0} required />
        </label>
      </div>
      <div className="row between wrap">
        <label className="check">
          <input type="checkbox" name="active" defaultChecked={t ? t.active : true} />
          <span>Действует</span>
        </label>
        <label className="field" style={{ maxWidth: 110 }}>
          <span>Порядок</span>
          <input type="number" step="1" name="sort" defaultValue={t?.sort ?? 0} />
        </label>
        <div className="row">
          <Submit className="btn primary">{t ? 'Сохранить' : 'Добавить уровень'}</Submit>
          {t && (
            <Submit className="btn danger" formAction={deleteTier} confirm="Удалить уровень?" pendingText="…">
              Удалить
            </Submit>
          )}
        </div>
      </div>
    </form>
  );
}

export default async function AdminSettings({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const s = await getSettings();
  const { data: tiers } = await db().from('loyalty_tiers').select('*').order('from_rub');
  return (
    <div className="stack">
      <Title>Настройки</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />
      <div className="card small muted">
        Виды доставки, комиссия, доп. услуги, надбавки и скидки настраиваются в разделе{' '}
        <Link href="/admin/pricing" style={{ color: 'var(--accent)' }}>
          «Цены и услуги»
        </Link>
        .
      </div>
      <form action={saveSettings} className="card stack">
        <div className="inline-form">
          <label className="check">
            <input name="px_cover" type="checkbox" defaultChecked={s.px_cover} /> Страховое покрытие доступно
          </label>
          {(
            [
              ['px_purchase', 'Курс закупки (0 — уточнить)'],
              ['px_insurance', 'Страховой сбор новых заказов, %'],
              ['px_handling', 'Обработка по умолчанию, ₽'],
              ['px_factor', 'Коэффициент превышения'],
              ['px_margin', 'Минимальная маржа, ₽'],
            ] as const
          ).map(([k, title]) => (
            <label key={k} className="field">
              <span>{title}</span>
              <input
                type="number"
                step={k === 'px_purchase' ? '.0001' : '.01'}
                min={k === 'px_factor' ? 1 : 0}
                name={k}
                defaultValue={s[k]}
                required
              />
            </label>
          ))}
          <label className="field">
            <span>Курс юаня, ₽</span>
            <input type="number" step="0.0001" min="0" name="cny_rate" defaultValue={s.cny_rate} required />
          </label>
          <label className="field">
            <span>Стандартная комиссия, ₽ (если нет подходящего правила)</span>
            <input type="number" step="1" min="0" name="service_fee" defaultValue={s.service_fee} required />
          </label>
          <label className="field">
            <span>Старые отправления · страховка, %</span>
            <input type="number" step="0.01" min="0" max="100" name="insurance_percent" defaultValue={s.insurance_percent} required />
          </label>
          <label className="field">
            <span>Лимит ручной скидки менеджера, % от расчёта (админу можно больше)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              max="100"
              name="manager_max_discount_pct"
              defaultValue={s.manager_max_discount_pct}
              required
            />
          </label>
        </div>
        <h3>Реферальная программа</h3>
        <p className="small muted">
          Другу — приветственный бонус один раз, когда его первый заказ приехал на склад. Пригласившему — процент от стоимости товара с
          каждого такого заказа друга.
        </p>
        <div className="inline-form">
          <label className="field">
            <span>Бонус другу, ₽ (один раз)</span>
            <input type="number" step="1" min="0" name="referral_bonus" defaultValue={s.referral_bonus} required />
          </label>
          <label className="field">
            <span>Пригласившему, % от товара</span>
            <input type="number" step="0.01" min="0" max="100" name="referral_percent" defaultValue={s.referral_percent} required />
          </label>
          <label className="field">
            <span>Срок процента, мес. (0 — без ограничения)</span>
            <input type="number" step="1" min="0" name="referral_months" defaultValue={s.referral_months} required />
          </label>
        </div>
        <label className="field">
          <span>Адрес склада ({'{CODE}'} — личный номер клиента; часть после пустой строки — подсказка)</span>
          <textarea name="warehouse_address" rows={8} defaultValue={s.warehouse_address} />
        </label>
        <label className="field">
          <span>Инструкция по пополнению</span>
          <textarea name="topup_instructions" rows={4} defaultValue={s.topup_instructions} />
        </label>
        <label className="field">
          Пробная цена, ¥<input name="trial" type="number" step=".01" min="0" />
        </label>
        <SettingsPreview />
        <Submit>Сохранить</Submit>
      </form>

      <h2 id="tiers" style={{ marginTop: 10 }}>
        Кэшбэк по подписке
      </h2>
      <p className="small muted">Ставка фиксируется при оплате заказа. Без подписки она равна 0%. При приёмке на складе кэшбэк начисляется только за товары.</p>
      <Link href="/admin/catalog" className="btn">Настроить ставки подписок</Link>
      <h3>Уровни по сумме выкупа</h3>
      <p className="small muted">Проценты ниже применяются только к заказам, оплаченным до перехода на подписочный кэшбэк.</p>
      {(tiers ?? []).length === 0 && (
        <div className="card small muted">
          Уровней нет, действуют запасные: Старт, Комфорт, Премиум, Эксперт, Легенда. Добавьте свои ниже.
        </div>
      )}
      {((tiers ?? []) as TierRow[]).map((t) => (
        <TierForm key={t.id} t={t} />
      ))}
      <h3 style={{ marginTop: 4 }}>Новый уровень</h3>
      <TierForm />
    </div>
  );
}
