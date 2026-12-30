import { includedFor } from '@/lib/benefits';
import { shipmentContext, membership } from '@/lib/quotes';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db, User } from '@/lib/db';
import { SHIPMENT_STATUS, dateRu, kg, money } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { requireStaff } from '@/lib/auth';
import { calcShipment, setShipmentStatus } from '../../actions';
import Submit from '@/components/Submit';
import ShipmentCalc from '@/components/ShipmentCalc';
import { getSettings } from '@/lib/settings';
import type { Rule } from '@/lib/commission';
import type { ExtraService, Line, SurchargeRule } from '@/lib/extras';
import { loadUsablePerks } from '@/lib/cases';
import { isPerkLine, PERK_LABEL } from '@/lib/perks';
import { Badge, Flash, KV, Photos, Title } from '@/components/ui';

export default async function AdminShipment({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { error?: string; ok?: string };
}) {
  await requireStaff();
  const { data: s } = await db().from('shipments').select('*').eq('id', params.id).maybeSingle();
  if (!s) notFound();
  const [
    { data: user },
    { data: parcels },
    { data: rulesData },
    settings,
    { data: tariffsData },
    { data: servicesData },
    { data: surchargesData },
    { data: linesData },
  ] = await Promise.all([
    db().from('users').select('*').eq('id', s.user_id).single(),
    db().from('parcels').select('id,no,title,weight_kg,photo_urls,order_id').eq('shipment_id', s.id),
    db().from('commission_rules').select('*').eq('active', true).order('sort').order('min_kg'),
    getSettings(),
    db().from('delivery_tariffs').select('name,per_kg,min_cost,client_rub').eq('active', true),
    db().from('extra_services').select('*').eq('active', true).order('sort').order('name'),
    db().from('surcharge_rules').select('*').eq('active', true).order('sort').order('name'),
    db().from('shipment_lines').select('kind,ref_id,name,amount,note').eq('shipment_id', s.id).order('created_at'),
  ]);
  const period = await membership(s.user_id);
  const services: ExtraService[] = (servicesData ?? []).map((x) => ({
    id: x.id,
    name: x.name,
    description: x.description ?? null,
    calc_type: x.calc_type,
    value: includedFor(x.included, period?.plan.code) ? 0 : Number(x.value),
    methods: x.methods ?? [],
    categories: x.categories ?? [],
    client_choice: !!x.client_choice,
  }));
  const surcharges: SurchargeRule[] = (surchargesData ?? []).map((x) => ({
    id: x.id,
    name: x.name,
    kind: x.kind,
    calc_type: x.calc_type,
    value: Number(x.value),
    applies_to: x.applies_to,
    methods: x.methods ?? [],
    categories: x.categories ?? [],
    min_kg: Number(x.min_kg),
    max_kg: x.max_kg == null ? null : Number(x.max_kg),
    auto_apply: !!x.auto_apply,
  }));
  const savedLines: Line[] = (linesData ?? []).map((l) => ({
    kind: l.kind,
    ref_id: l.ref_id ?? null,
    name: l.name,
    amount: Number(l.amount),
    note: l.note ?? null,
  }));
  const requestedNames = services.filter((x) => (s.requested_services ?? []).includes(x.id)).map((x) => x.name);
  // Призы клиента из кейсов: применяются к расчёту автоматически (строки призов в форме не редактируются)
  const perks = await loadUsablePerks(s.user_id, s.id);
  const calcLines = savedLines.filter((l) => !isPerkLine(l) && l.name !== 'X BLACK · доставка');
  // Тариф доставки по способу, который выбрал клиент (совпадение названия)
  const { goodsRub, serviceBase, onlyModern, modern } = parcels?.length
    ? await shipmentContext(s.id)
    : { goodsRub: 0, serviceBase: 0, onlyModern: false, modern: [] };
  const tariffRow = (tariffsData ?? []).find((t) => (!modern.length || t.client_rub) && t.name.trim() === (s.method ?? '').trim());
  const tariff = tariffRow ? { name: tariffRow.name, per_kg: Number(tariffRow.per_kg), min_cost: Number(tariffRow.min_cost) } : null;
  const u = user as User;
  const rules: Rule[] = (rulesData ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    min_kg: Number(r.min_kg),
    max_kg: r.max_kg == null ? null : Number(r.max_kg),
    fee_type: r.fee_type,
    value: Number(r.value),
  }));
  // Стоимость товара в рублях по заказам, из которых собраны посылки (для процентной комиссии и страховки)
  const st = SHIPMENT_STATUS[s.status];
  const total = (parcels ?? []).reduce((a, p) => a + (Number(p.weight_kg) || 0), 0);
  const canCalc = s.status === 'requested' || s.status === 'priced';
  const closed = s.status === 'cancelled' || s.status === 'delivered';

  return (
    <div className="stack">
      <Title action={<Badge tone={st.tone}>{st.label}</Badge>}>Отправление #{s.no}</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      <div className="grid-2">
        <div className="card">
          <KV k="Клиент">
            <Link href={`/admin/users/${u.id}`} style={{ color: 'var(--accent)' }}>
              {clientCode(u.client_no)} · {u.name}
            </Link>
          </KV>
          <KV k="Баланс клиента">{money(u.balance)}</KV>
          <KV k="Способ">{s.method || '—'}</KV>
          {requestedNames.length > 0 && <KV k="Услуги, выбранные клиентом">{requestedNames.join(', ')}</KV>}
          {perks.length > 0 && (
            <KV k="🎁 Призы клиента">
              {perks
                .map(
                  (p) => `${PERK_LABEL[p.kind]}${p.kind === 'free_delivery' && p.params?.max_kg ? ` (до ${p.params.max_kg} кг)` : ''}`,
                )
                .join(', ')}{' '}
              · применятся при расчёте
            </KV>
          )}
          <KV k="Создано">{dateRu(s.created_at)}</KV>
          <KV k="Вес (клиентский итог)">{kg(total)}</KV>
          <KV k="Вес после упаковки">{s.weight_kg != null ? kg(s.weight_kg) : '—'}</KV>
          {savedLines.map((l, i) => (
            <KV key={i} k={l.name}>
              {l.amount < 0 ? '−' : '+'}
              {money(Math.abs(l.amount))}
              {l.note ? ` · ${l.note}` : ''}
            </KV>
          ))}
          <KV k="Стоимость">{s.cost_rub != null ? money(s.cost_rub) : '—'}</KV>
          <KV k="Трек">{s.track || '—'}</KV>
        </div>
        <div className="card">
          <div className="small muted">Адрес</div>
          <p>{s.address_text}</p>
          {s.comment && (
            <p className="small muted" style={{ marginTop: 8 }}>
              Комментарий: {s.comment}
            </p>
          )}
        </div>
      </div>

      <div className="card">
        <h3>Посылки</h3>
        {(parcels ?? []).map((p) => (
          <div key={p.id} style={{ marginTop: 10 }}>
            <div className="row between">
              <span>
                #{p.no} · {p.title || 'Посылка'}
              </span>
              <span className="muted small">{p.weight_kg != null ? kg(p.weight_kg) : '—'}</span>
            </div>
            <Photos urls={p.photo_urls} />
          </div>
        ))}
        {(parcels ?? []).length === 0 && <p className="small muted mt">Посылок нет</p>}
      </div>

      {canCalc && (
        <ShipmentCalc
          prepaid={onlyModern}
          regulated={modern.length > 0}
          action={calcShipment}
          shipmentId={s.id}
          rules={rules}
          goodsRub={goodsRub}
          serviceBase={serviceBase}
          black={period?.plan.code === 'BLACK' ? period : null}
          defaultWeight={Number(s.weight_kg ?? total) || 0}
          insurancePct={settings.insurance_percent}
          fallbackFee={settings.service_fee}
          tariff={tariff}
          method={s.method ?? ''}
          places={(parcels ?? []).length || 1}
          services={services}
          surcharges={surcharges}
          requestedServiceIds={s.requested_services ?? []}
          initialLines={calcLines}
          perks={perks}
          hasSavedCalc={s.status === 'priced'}
          initial={{
            delivery: s.delivery_rub != null ? Number(s.delivery_rub) : null,
            insurance: s.insurance_rub != null ? Number(s.insurance_rub) : null,
            commission: s.commission_rub != null ? Number(s.commission_rub) : null,
            category: s.category ?? null,
            ruleId: s.commission_rule_id ?? null,
          }}
        />
      )}

      {!closed && (
        <form action={setShipmentStatus} className="card stack">
          <h3>Статус</h3>
          <input type="hidden" name="id" value={s.id} />
          <div className="inline-form">
            <label className="field">
              <span>Фактические расходы для отчёта, ₽. Лимит восстановится полностью</span>
              <input name="incurred" type="number" step=".01" min="0" defaultValue="0" />
            </label>
            <label className="field">
              <span>Статус</span>
              <select name="status" defaultValue={s.status}>
                {Object.entries(SHIPMENT_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Трек (пусто — создастся сам)</span>
              <input type="text" name="track" defaultValue={s.track ?? ''} placeholder="Сгенерируется автоматически" />
            </label>
          </div>
          <Submit>Сохранить статус и уведомить</Submit>
          <p className="xs muted">
            Кэшбэк за товары начисляется при приёмке заказа на складе. «Отменено» вернёт деньги, если отправление оплачено, и
            вернёт посылки на склад.
          </p>
        </form>
      )}
    </div>
  );
}
