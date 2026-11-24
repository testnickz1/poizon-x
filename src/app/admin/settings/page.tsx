import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { db } from '@/lib/db';
import { FEE_TYPES } from '@/lib/commission';
import { saveSettings, saveRule, deleteRule } from '../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

type RuleRow = {
  id: string;
  name: string;
  category: string | null;
  min_kg: number;
  max_kg: number | null;
  fee_type: string;
  value: number;
  active: boolean;
  sort: number;
};

function RuleForm({ r }: { r?: RuleRow }) {
  return (
    <form action={saveRule} className="card stack">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="inline-form">
        <label className="field"><span>Название</span><input type="text" name="name" defaultValue={r?.name ?? ''} required placeholder="Например: Обувь до 3 кг" /></label>
        <label className="field"><span>Вид товара (пусто — любой)</span><input type="text" name="category" defaultValue={r?.category ?? ''} placeholder="Например: обувь" /></label>
      </div>
      <div className="inline-form">
        <label className="field"><span>Вес от, кг</span><input type="number" step="0.001" min="0" name="min_kg" defaultValue={r ? Number(r.min_kg) : 0} /></label>
        <label className="field"><span>Вес до, кг (пусто — без предела)</span><input type="number" step="0.001" min="0" name="max_kg" defaultValue={r?.max_kg != null ? Number(r.max_kg) : ''} /></label>
        <label className="field">
          <span>Как считать</span>
          <select name="fee_type" defaultValue={r?.fee_type ?? 'fixed'}>
            {FEE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Значение</span><input type="number" step="0.01" min="0" name="value" defaultValue={r ? Number(r.value) : ''} required /></label>
      </div>
      <div className="row between wrap">
        <label className="check"><input type="checkbox" name="active" defaultChecked={r ? r.active : true} /><span>Действует</span></label>
        <label className="field" style={{ maxWidth: 110 }}><span>Порядок</span><input type="number" step="1" name="sort" defaultValue={r?.sort ?? 0} /></label>
        <div className="row">
          <Submit className="btn primary">{r ? 'Сохранить' : 'Добавить правило'}</Submit>
          {r && <Submit className="btn danger" formAction={deleteRule} confirm="Удалить правило?" pendingText="…">Удалить</Submit>}
        </div>
      </div>
    </form>
  );
}

export default async function AdminSettings({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const s = await getSettings();
  const { data: rules } = await db().from('commission_rules').select('*').order('sort').order('min_kg');
  return (
    <div className="stack">
      <Title>Настройки</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />
      <form action={saveSettings} className="card stack">
        <div className="inline-form">
          <label className="field"><span>Курс юаня, ₽</span><input type="number" step="0.0001" min="0" name="cny_rate" defaultValue={s.cny_rate} required /></label>
          <label className="field"><span>Стандартная комиссия, ₽ (если нет подходящего правила)</span><input type="number" step="1" min="0" name="service_fee" defaultValue={s.service_fee} required /></label>
          <label className="field"><span>Страховка, % от стоимости товара</span><input type="number" step="0.01" min="0" max="100" name="insurance_percent" defaultValue={s.insurance_percent} required /></label>
          <label className="field"><span>Реферальный бонус, ₽</span><input type="number" step="1" min="0" name="referral_bonus" defaultValue={s.referral_bonus} required /></label>
        </div>
        <label className="field">
          <span>Способы доставки (через запятую)</span>
          <input type="text" name="delivery_methods" defaultValue={s.delivery_methods} />
        </label>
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

      <h2 style={{ marginTop: 10 }}>Виды комиссии</h2>
      <p className="small muted">
        Комиссия добавляется при расчёте отправления вместе со страховкой и доставкой. Правило подбирается по виду товара и весу посылки: приоритет у правила с
        совпавшим видом товара и большей нижней границей веса. Менеджер может изменить сумму вручную. Если подходящего правила нет, берётся стандартная комиссия.
      </p>
      {(rules ?? []).length === 0 && <div className="card small muted">Правил пока нет. Добавьте первое ниже.</div>}
      {((rules ?? []) as RuleRow[]).map((r) => (
        <RuleForm key={r.id} r={r} />
      ))}
      <h3 style={{ marginTop: 4 }}>Новое правило</h3>
      <RuleForm />
    </div>
  );
}