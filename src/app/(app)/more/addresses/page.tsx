import { Trash2 } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { safeNext } from '@/lib/forms';
import { addAddress, deleteAddress } from '../../actions';
import Submit from '@/components/Submit';
import { Empty, Flash, Title } from '@/components/ui';
import { updateAddressForm } from './actions';
import { MapPin } from 'lucide-react';

export default async function AddressesPage({ searchParams }: { searchParams: { error?: string; ok?: string; next?: string } }) {
  const u = await requireUser();
  const { data } = await db().from('addresses').select('*').eq('user_id', u.id).order('created_at');
  const next = safeNext(searchParams.next, '');

  return (
    <div className="stack">
      <Title>Мои адреса</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      {(data ?? []).length === 0 ? (
        <Empty icon={<MapPin />} title="Адресов пока нет" text="Добавьте адрес или ПВЗ, куда отправлять посылки" />
      ) : (
        <div className="list">
          {(data ?? []).map((a) => (
            <div key={a.id} className="card stack">
              <div className="row between">
                <div className="grow">
                  <b>{a.recipient}</b>
                  <div className="small muted">{a.phone}</div>
                  <div className="small">{a.city}, {a.address}</div>
                </div>
                <form action={deleteAddress}>
                  <input type="hidden" name="id" value={a.id} />
                  <Submit className="btn sm danger" pendingText="…" confirm="Удалить адрес?"><Trash2 size={16} /></Submit>
                </form>
              </div>
              <details>
                <summary className="small" style={{ cursor: 'pointer', color: 'var(--accent)' }}>Изменить</summary>
                <form action={updateAddressForm} className="stack" style={{ marginTop: 10 }}>
                  <input type="hidden" name="id" value={a.id} />
                  <label className="field"><span>ФИО получателя</span><input type="text" name="recipient" defaultValue={a.recipient} required /></label>
                  <label className="field"><span>Телефон</span><input type="tel" name="phone" defaultValue={a.phone} required /></label>
                  <label className="field"><span>Город</span><input type="text" name="city" defaultValue={a.city} required /></label>
                  <label className="field"><span>Адрес или ПВЗ</span><textarea name="address" defaultValue={a.address} required /></label>
                  <Submit>Сохранить изменения</Submit>
                </form>
              </details>
            </div>
          ))}
        </div>
      )}

      <form action={addAddress} className="card stack">
        <h3>Новый адрес</h3>
        <input type="hidden" name="next" value={next} />
        <label className="field"><span>ФИО получателя</span><input type="text" name="recipient" required /></label>
        <label className="field"><span>Телефон</span><input type="tel" name="phone" placeholder="+7" required /></label>
        <label className="field"><span>Город</span><input type="text" name="city" required /></label>
        <label className="field"><span>Адрес или ПВЗ</span><textarea name="address" required /></label>
        <Submit>Сохранить адрес</Submit>
      </form>
    </div>
  );
}