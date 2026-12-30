import { includedFor } from '@/lib/benefits';
import { membership } from '@/lib/quotes';
import Link from 'next/link';
import { Package } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getDeliveryMethods } from '@/lib/settings';
import { serviceValueLabel, type ExtraService } from '@/lib/extras';
import { kg } from '@/lib/format';
import { createShipment } from '../../actions';
import Submit from '@/components/Submit';
import { Empty, Flash, Title } from '@/components/ui';

export default async function NewShipmentPage({ searchParams }: { searchParams: { error?: string } }) {
  const u = await requireUser();
  const [{ data: parcels }, { data: addresses }, methods, { data: servicesData }] = await Promise.all([
    db().from('parcels').select('id,no,title,weight_kg,order_id').eq('user_id', u.id).eq('status', 'in_stock').order('created_at'),
    db().from('addresses').select('*').eq('user_id', u.id).order('created_at'),
    getDeliveryMethods(),
    db().from('extra_services').select('*').eq('active', true).eq('client_choice', true).order('sort').order('name'),
  ]);
  const period = await membership(u.id);
  const included = new Set(servicesData?.filter((x) => includedFor(x.included, period?.plan.code)).map((x) => x.id));
  const services: ExtraService[] = (servicesData ?? []).map((x) => ({
    id: x.id,
    name: x.name,
    description: x.description ?? null,
    calc_type: x.calc_type,
    value: Number(x.value),
    methods: x.methods ?? [],
    categories: x.categories ?? [],
    client_choice: true,
  }));

  if (!parcels || parcels.length === 0) {
    return (
      <>
        <Title>Отправить</Title>
        <Empty
          icon={<Package />}
          title="На складе пока пусто"
          text="Когда товары придут на склад, их можно будет отправить"
          href="/warehouse"
          action="Перейти на склад"
        />
      </>
    );
  }

  const ids = parcels.map((x) => x.order_id).filter(Boolean);
  const { data: orders } = ids.length
    ? await db().from('orders').select('id,px_quote').eq('user_id', u.id).in('id', ids)
    : { data: [] };
  const suggested = new Set(orders?.flatMap((o) => o.px_quote?.serviceIds ?? []));
  const nextUrl = encodeURIComponent('/shipments/new');

  return (
    <>
      <Title>Новое отправление</Title>
      <form action={createShipment} className="stack">
        <Flash error={searchParams.error} />

        <div className="card stack">
          <h3>Посылки</h3>
          {parcels.map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" name="parcel" value={p.id} defaultChecked />
              <span>
                {p.title || 'Посылка'}{' '}
                <span className="muted small">
                  #{p.no}
                  {p.weight_kg != null ? ` · ${kg(p.weight_kg)}` : ''}
                </span>
              </span>
            </label>
          ))}
        </div>

        <div className="card stack">
          <h3>Адрес доставки</h3>
          {(addresses ?? []).length === 0 && <p className="small muted">Адресов пока нет — добавьте первый.</p>}
          {(addresses ?? []).map((a, i) => (
            <label key={a.id} className="check">
              <input type="radio" name="address" value={a.id} defaultChecked={i === 0} required />
              <span>
                {a.recipient}, {a.phone}
                <br />
                <span className="muted small">
                  {a.city}, {a.address}
                </span>
              </span>
            </label>
          ))}
          <Link href={`/more/addresses?next=${nextUrl}`} className="btn sm">
            + Добавить адрес
          </Link>
        </div>

        {methods.length > 0 && (
          <div className="card stack">
            <h3>Вид доставки</h3>
            {methods.map((m, i) => (
              <label key={m.name} className="check">
                <input type="radio" name="method" value={m.name} defaultChecked={i === 0} required />
                <span>
                  {m.name}
                  {m.days ? <span className="muted small"> · {m.days}</span> : null}
                  {m.per_kg > 0 ? <span className="muted small"> · {m.per_kg} ₽/кг</span> : null}
                  {m.description ? (
                    <>
                      <br />
                      <span className="muted small">{m.description}</span>
                    </>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        )}

        {services.length > 0 && (
          <div className="card stack">
            <h3>Дополнительные услуги</h3>
            <p className="small muted">
              При объединении посылок отметьте нужные услуги для общей коробки. Внешняя обратная пересылка оплачивается отдельно по
              согласованию. Отметьте, что нужно. Итоговую стоимость менеджер посчитает после взвешивания и пришлёт вам.
            </p>
            {services.map((sv) => (
              <label key={sv.id} className="check">
                <input type="checkbox" name="service" value={sv.id} defaultChecked={parcels.length === 1 && suggested.has(sv.id)} />
                <span>
                  {sv.name}{' '}
                  <span className="muted small">· {included.has(sv.id) ? 'Включено в подписку' : serviceValueLabel(sv)}</span>
                  {sv.methods.length > 0 ? <span className="muted small"> · только: {sv.methods.join(', ')}</span> : null}
                  {sv.description ? (
                    <>
                      <br />
                      <span className="muted small">{sv.description}</span>
                    </>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
        )}

        <label className="field">
          <span>Комментарий</span>
          <textarea name="comment" />
        </label>

        <Submit>Отправить на расчёт</Submit>
        <p className="small muted center">Менеджер взвесит посылку и пришлёт стоимость</p>
      </form>
    </>
  );
}
