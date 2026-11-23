import Link from 'next/link';
import { Package } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings, methodsList } from '@/lib/settings';
import { kg } from '@/lib/format';
import { createShipment } from '../../actions';
import Submit from '@/components/Submit';
import { Empty, Flash, Title } from '@/components/ui';

export default async function NewShipmentPage({ searchParams }: { searchParams: { error?: string } }) {
  const u = await requireUser();
  const [{ data: parcels }, { data: addresses }, settings] = await Promise.all([
    db().from('parcels').select('id,no,title,weight_kg').eq('user_id', u.id).eq('status', 'in_stock').order('created_at'),
    db().from('addresses').select('*').eq('user_id', u.id).order('created_at'),
    getSettings(),
  ]);
  const methods = methodsList(settings);

  if (!parcels || parcels.length === 0) {
    return (
      <>
        <Title>Отправить</Title>
        <Empty icon={<Package />} title="На складе пока пусто" text="Когда товары придут на склад, их можно будет отправить" href="/warehouse" action="Перейти на склад" />
      </>
    );
  }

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
                {p.title || 'Посылка'} <span className="muted small">#{p.no}{p.weight_kg != null ? ` · ${kg(p.weight_kg)}` : ''}</span>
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
                <span className="muted small">{a.city}, {a.address}</span>
              </span>
            </label>
          ))}
          <Link href={`/more/addresses?next=${nextUrl}`} className="btn sm">+ Добавить адрес</Link>
        </div>

        {methods.length > 0 && (
          <label className="field">
            <span>Способ доставки</span>
            <select name="method" required>
              {methods.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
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