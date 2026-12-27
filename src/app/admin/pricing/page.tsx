import { RulePreview } from '../catalog/Preview';
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { FEE_TYPES } from '@/lib/commission';
import {
  SERVICE_CALC,
  SURCHARGE_BASE,
  SURCHARGE_CALC,
  SURCHARGE_KINDS,
  serviceValueLabel,
  surchargeValueLabel,
  type ExtraService,
  type SurchargeRule,
} from '@/lib/extras';
import {
  saveRule,
  deleteRule,
  saveTariff,
  deleteTariff,
  saveService,
  deleteService,
  saveSurcharge,
  deleteSurcharge,
} from '../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

type RuleRow = {
  unit: string;
  minimum: number;
  id: string;
  name: string;
  category: string | null;
  fee_type: string;
  value: number;
  active: boolean;
  sort: number;
};
type TariffRow = {
  client_rub: boolean;
  id: string;
  name: string;
  days: string | null;
  description: string | null;
  per_kg: number;
  min_cost: number;
  active: boolean;
  sort: number;
};
type ServiceRow = ExtraService & { included: string[]; cost: number; active: boolean; sort: number };
type SurchargeRow = SurchargeRule & { active: boolean; sort: number };

const list = (a: string[] | null | undefined) => (a ?? []).join(', ');

function Footer({
  isNew,
  activeDefault,
  sort,
  canDelete,
  del,
  delText,
  addText,
}: {
  isNew: boolean;
  activeDefault: boolean;
  sort: number;
  canDelete: boolean;
  del: (fd: FormData) => Promise<void>;
  delText: string;
  addText: string;
}) {
  return (
    <div className="row between wrap">
      <label className="check">
        <input type="checkbox" name="active" defaultChecked={activeDefault} />
        <span>Действует</span>
      </label>
      <label className="field" style={{ maxWidth: 110 }}>
        <span>Порядок</span>
        <input type="number" step="1" name="sort" defaultValue={sort} />
      </label>
      <div className="row">
        <Submit className="btn primary">{isNew ? addText : 'Сохранить'}</Submit>
        {canDelete && (
          <Submit className="btn danger" formAction={del} confirm={delText} pendingText="…">
            Отключить
          </Submit>
        )}
      </div>
    </div>
  );
}

function RuleForm({ r }: { r?: RuleRow }) {
  return (
    <form action={saveRule} className="card stack">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="inline-form">
        <label className="field">
          <span>Название</span>
          <input type="text" name="name" defaultValue={r?.name ?? ''} required placeholder="Например: Обувь" />
        </label>
        <label className="field">
          <span>Вид товара (пусто — любой)</span>
          <input type="text" name="category" defaultValue={r?.category ?? ''} placeholder="Например: обувь" />
        </label>
      </div>
      <div className="inline-form">
        <label className="field">
          <span>Как считать</span>
          <select name="fee_type" defaultValue={r?.fee_type ?? 'fixed'}>
            {FEE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Значение</span>
          <input type="number" step="0.01" min="0" name="value" defaultValue={r ? Number(r.value) : ''} required />
        </label>
      </div>
      <label className="field">
        <span>Минимум, ₽</span>
        <input name="minimum" type="number" step=".01" min="0" defaultValue={r?.minimum ?? 0} />
      </label>
      <label className="field">
        <span>Начисление</span>
        <select name="unit" defaultValue={r?.unit}>
          <option value="order">За заказ</option>
          <option value="line">За позицию</option>
          <option value="item">За штуку</option>
        </select>
      </label>
      <RulePreview />
      <Footer
        isNew={!r}
        activeDefault={r ? r.active : true}
        sort={r?.sort ?? 0}
        canDelete={!!r}
        del={deleteRule}
        delText="Отключить правило?"
        addText="Добавить правило"
      />
    </form>
  );
}

function TariffForm({ t }: { t?: TariffRow }) {
  return (
    <form action={saveTariff} className="card stack">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="inline-form">
        <label className="field">
          <span>Название вида доставки</span>
          <input type="text" name="name" defaultValue={t?.name ?? ''} required placeholder="Например: Авиа" />
        </label>
        <label className="field">
          <span>Срок</span>
          <input type="text" name="days" defaultValue={t?.days ?? ''} placeholder="Например: 7–12 дней" />
        </label>
      </div>
      <div className="inline-form">
        <label className="field">
          <span>Стоимость за 1 кг, ₽</span>
          <input type="number" step="0.01" min="0" name="per_kg" defaultValue={t ? Number(t.per_kg) : ''} required />
        </label>
        <label className="field">
          <span>Минимум за отправление, ₽</span>
          <input type="number" step="0.01" min="0" name="min_cost" defaultValue={t ? Number(t.min_cost) : 0} />
        </label>
      </div>
      <label className="field">
        <span>Описание для клиента (необязательно)</span>
        <input
          type="text"
          name="description"
          defaultValue={t?.description ?? ''}
          placeholder="Например: быстрее, подходит для лёгких посылок"
        />
      </label>
      <label className="check">
        <input type="checkbox" name="client_rub" defaultChecked={t ? t.client_rub : true} />
        Клиентский тариф в рублях
      </label>
      <Footer
        isNew={!t}
        activeDefault={t ? t.active : true}
        sort={t?.sort ?? 0}
        canDelete={!!t}
        del={deleteTariff}
        delText="Отключить вид доставки?"
        addText="Добавить вид доставки"
      />
    </form>
  );
}

function ServiceForm({ s }: { s?: ServiceRow }) {
  return (
    <form action={saveService} className="card stack">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="inline-form">
        <label className="field">
          <span>Название услуги</span>
          <input type="text" name="name" defaultValue={s?.name ?? ''} required placeholder="Например: Обрешётка" />
        </label>
        <label className="field">
          <span>Как считать</span>
          <select name="calc_type" defaultValue={s?.calc_type ?? 'fixed'}>
            {SERVICE_CALC.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Значение</span>
          <input type="number" step="0.01" min="0" name="value" defaultValue={s ? Number(s.value) : 0} />
        </label>
      </div>
      <label className="field">
        <span>Описание для клиента (необязательно)</span>
        <input type="text" name="description" defaultValue={s?.description ?? ''} />
      </label>
      <div className="inline-form">
        <label className="field">
          <span>Виды доставки (через запятую, пусто — везде)</span>
          <input type="text" name="methods" defaultValue={list(s?.methods)} placeholder="Например: Авиа, Авто" />
        </label>
        <label className="field">
          <span>Виды товара (через запятую, пусто — любые)</span>
          <input type="text" name="categories" defaultValue={list(s?.categories)} placeholder="Например: обувь, одежда" />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" name="client_choice" defaultChecked={s ? s.client_choice : true} />
        <span>Клиент может выбрать при оформлении отправления</span>
      </label>
      <label className="field">
        <span>Себестоимость, ₽</span>
        <input name="cost" type="number" min="0" step=".01" defaultValue={s?.cost ?? ''} />
      </label>
      {['LITE', 'PLUS', 'BLACK'].map((x) => (
        <label key={x} className="check">
          <input type="checkbox" name="included" value={x} defaultChecked={s?.included.includes(x)} />
          Включено в X {x}
        </label>
      ))}
      <Footer
        isNew={!s}
        activeDefault={s ? s.active : false}
        sort={s?.sort ?? 0}
        canDelete={!!s}
        del={deleteService}
        delText="Отключить услугу? В уже рассчитанных отправлениях она сохранится."
        addText="Добавить услугу"
      />
    </form>
  );
}

function SurchargeForm({ r }: { r?: SurchargeRow }) {
  return (
    <form action={saveSurcharge} className="card stack">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="inline-form">
        <label className="field">
          <span>Название</span>
          <input type="text" name="name" defaultValue={r?.name ?? ''} required placeholder="Например: Надбавка за хрупкое" />
        </label>
        <label className="field">
          <span>Что это</span>
          <select name="kind" defaultValue={r?.kind ?? 'surcharge'}>
            {SURCHARGE_KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="inline-form">
        <label className="field">
          <span>Как считать</span>
          <select name="calc_type" defaultValue={r?.calc_type ?? 'fixed'}>
            {SURCHARGE_CALC.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Значение</span>
          <input type="number" step="0.01" min="0" name="value" defaultValue={r ? Number(r.value) : 0} />
        </label>
        <label className="field">
          <span>База для процента</span>
          <select name="applies_to" defaultValue={r?.applies_to ?? 'total'}>
            {SURCHARGE_BASE.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="inline-form">
        <label className="field">
          <span>Виды доставки (пусто — любые)</span>
          <input type="text" name="methods" defaultValue={list(r?.methods)} />
        </label>
        <label className="field">
          <span>Виды товара (пусто — любые)</span>
          <input type="text" name="categories" defaultValue={list(r?.categories)} />
        </label>
      </div>
      <div className="inline-form">
        <label className="field">
          <span>Вес от, кг</span>
          <input type="number" step="0.001" min="0" name="min_kg" defaultValue={r ? Number(r.min_kg) : 0} />
        </label>
        <label className="field">
          <span>Вес до, кг (пусто — без предела)</span>
          <input type="number" step="0.001" min="0" name="max_kg" defaultValue={r?.max_kg ?? ''} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" name="auto_apply" defaultChecked={r ? r.auto_apply : true} />
        <span>Применять автоматически, когда подходят условия (иначе менеджер ставит галочку вручную)</span>
      </label>
      <Footer
        isNew={!r}
        activeDefault={r ? r.active : false}
        sort={r?.sort ?? 0}
        canDelete={!!r}
        del={deleteSurcharge}
        delText="Отключить? В уже рассчитанных отправлениях она сохранится."
        addText="Добавить"
      />
    </form>
  );
}

export default async function AdminPricing({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const [{ data: rules }, { data: tariffs }, { data: services }, { data: surcharges }] = await Promise.all([
    db().from('commission_rules').select('*').order('sort').order('name'),
    db().from('delivery_tariffs').select('*').order('sort').order('name'),
    db().from('extra_services').select('*').order('sort').order('name'),
    db().from('surcharge_rules').select('*').order('sort').order('name'),
  ]);
  const methodNames = ((tariffs ?? []) as TariffRow[]).map((t) => t.name);

  return (
    <div className="stack">
      <Title>Цены и услуги</Title>
      <a className="btn" href="/admin/catalog">
        Товары и модели · подписки
      </a>
      <a href="/admin/reports" className="btn">
        Финансы и перевозчики
      </a>
      <Flash error={searchParams.error} success={searchParams.ok} />
      <div className="card small muted">
        Здесь настраивается всё, из чего складывается стоимость отправления: <b>доставка</b> (по виду доставки), <b>комиссия</b> (по
        виду товара), <b>доп. услуги</b>, <b>надбавки и скидки</b>. Страховка и курс — в разделе «Настройки». Менеджер выбирает услуги
        в расчёте отправления, итог считается сам. Рассчитанные отправления не меняются, когда вы правите цены: названия и суммы
        сохраняются при расчёте.
      </div>

      <h2 id="delivery" style={{ marginTop: 10 }}>
        Виды доставки
      </h2>
      <p className="small muted">
        Клиент выбирает вид доставки при оформлении отправления. Стоимость — за 1 кг, но не меньше минимума. Название вида потом
        используется в условиях услуг и надбавок. Пока видов нет, клиент видит старый список из раздела «Настройки».
      </p>
      {(tariffs ?? []).length === 0 && <div className="card small muted">Видов доставки пока нет. Добавьте первый ниже.</div>}
      {((tariffs ?? []) as TariffRow[]).map((t) => (
        <TariffForm key={t.id} t={t} />
      ))}
      <h3 style={{ marginTop: 4 }}>Новый вид доставки</h3>
      <TariffForm />

      <h2 id="commission" style={{ marginTop: 10 }}>
        Виды комиссии
      </h2>
      <p className="small muted">
        Комиссия подбирается по виду товара: фиксированная сумма, процент от стоимости товара или ₽ за 1 кг. Правило с совпавшим видом
        важнее общего (без вида). Если подходящего правила нет, берётся стандартная комиссия из «Настроек».
      </p>
      {(rules ?? []).length === 0 && <div className="card small muted">Правил пока нет. Добавьте первое ниже.</div>}
      {((rules ?? []) as RuleRow[]).map((r) => (
        <RuleForm key={r.id} r={r} />
      ))}
      <h3 style={{ marginTop: 4 }}>Новое правило комиссии</h3>
      <RuleForm />

      <h2 id="services" style={{ marginTop: 10 }}>
        Доп. услуги
      </h2>
      <p className="small muted">
        Каталог услуг: упаковка, проверка, срочность, доставка до клиента и так далее. Услугу можно ограничить видами доставки и
        товара. Если включено «клиент может выбрать», она появится в форме оформления отправления, иначе её добавляет только менеджер.
        Новые услуги выключены, пока вы их не включите.
        {methodNames.length > 0 && (
          <>
            {' '}
            Сейчас доступны виды доставки: <b>{methodNames.join(', ')}</b>.
          </>
        )}
      </p>
      {(services ?? []).length === 0 && <div className="card small muted">Услуг пока нет. Добавьте первую ниже.</div>}
      {((services ?? []) as ServiceRow[]).map((s) => (
        <div key={s.id} className="stack">
          <div className="small muted" style={{ marginBottom: -6 }}>
            {s.name} · {serviceValueLabel(s)}
            {s.active ? '' : ' · выключена'}
          </div>
          <ServiceForm s={s} />
        </div>
      ))}
      <h3 style={{ marginTop: 4 }}>Новая услуга</h3>
      <ServiceForm />

      <h2 id="surcharges" style={{ marginTop: 10 }}>
        Надбавки и скидки
      </h2>
      <p className="small muted">
        Универсальные правила: надбавка (+) или скидка (−), фиксированная сумма, процент или ₽ за кг. Процент считается от выбранной
        базы (доставка, комиссия, весь итог и т.д.). Можно ограничить видом доставки, видом товара и весом. «Автоматически» — правило
        само попадает в расчёт, когда подходят условия; иначе менеджер ставит галочку.
      </p>
      {(surcharges ?? []).length === 0 && <div className="card small muted">Правил пока нет. Добавьте первое ниже.</div>}
      {((surcharges ?? []) as SurchargeRow[]).map((r) => (
        <div key={r.id} className="stack">
          <div className="small muted" style={{ marginBottom: -6 }}>
            {r.name} · {surchargeValueLabel(r)}
            {r.active ? '' : ' · выключено'}
          </div>
          <SurchargeForm r={r} />
        </div>
      ))}
      <h3 style={{ marginTop: 4 }}>Новая надбавка или скидка</h3>
      <SurchargeForm />
    </div>
  );
}
