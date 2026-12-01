import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { PARCEL_STATUS, dateRu, kg } from '@/lib/format';
import { clientCode } from '@/lib/config';
import { receiveParcel, receiveManual } from '../actions';
import Submit from '@/components/Submit';
import { Badge, Flash, Photos, Tabs } from '@/components/ui';

type Row = {
  id: string; no: number; title: string; track: string | null; status: string; weight_kg: number | null;
  photo_urls: string[]; arrived_at: string | null; created_at: string; source: string;
  users: { client_no: number; name: string; id: string };
};

export default async function AdminParcels({ searchParams }: { searchParams: { tab?: string; error?: string; ok?: string } }) {
  await requireStaff();
  // На складе показываем только то, что физически ждёт обработки: едет на склад и лежит на складе.
  // «В отправлении» и «Отправлен» смотрятся в карточке отправления.
  const TABS = ['incoming', 'in_stock'];
  const tab = searchParams.tab && TABS.includes(searchParams.tab) ? searchParams.tab : 'incoming';
  const { data } = await db()
    .from('parcels')
    .select('*,users!inner(id,client_no,name)')
    .eq('status', tab)
    .order('created_at', { ascending: false })
    .limit(200);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="stack">
      <Flash error={searchParams.error} success={searchParams.ok} />
      <Tabs items={TABS.map((k) => ({ href: `/admin/parcels?tab=${k}`, label: PARCEL_STATUS[k].label, active: k === tab }))} />

      <div className="list">
        {rows.length === 0 && <div className="card muted">Посылок в этом статусе нет</div>}
        {rows.map((p) => (
          <div key={p.id} className="card">
            <div className="row between wrap">
              <div>
                <b>#{p.no} · {p.title || 'Посылка'}</b>
                <div className="small muted">
                  <Link href={`/admin/users/${p.users.id}`} style={{ color: 'var(--accent)' }}>{clientCode(p.users.client_no)}</Link> · {p.users.name}
                  {p.track ? ` · трек ${p.track}` : ''} · {dateRu(p.created_at)}
                </div>
              </div>
              <div className="row">
                {p.weight_kg != null && <Badge tone="ok">{kg(p.weight_kg)}</Badge>}
                <Badge tone={PARCEL_STATUS[p.status].tone}>{PARCEL_STATUS[p.status].label}</Badge>
              </div>
            </div>
            <Photos urls={p.photo_urls} />
            {p.status === 'incoming' && (
              <form action={receiveParcel} className="inline-form mt">
                <input type="hidden" name="id" value={p.id} />
                <label className="field"><span>Вес, кг</span><input type="number" step="0.001" min="0" name="weight" required /></label>
                <label className="field"><span>Фото</span><input type="file" name="photos" accept="image/*" multiple /></label>
                <Submit className="btn primary">Принять</Submit>
              </form>
            )}
          </div>
        ))}
      </div>

      <form action={receiveManual} className="card stack">
        <h3>Принять посылку без заявки</h3>
        <div className="inline-form">
          <label className="field"><span>Личный номер (PX-100001 или 100001)</span><input type="text" name="code" required /></label>
          <label className="field"><span>Трек (пусто — создастся сам)</span><input type="text" name="track" placeholder="Сгенерируется автоматически" /></label>
          <label className="field"><span>Что внутри</span><input type="text" name="title" /></label>
          <label className="field"><span>Вес, кг</span><input type="number" step="0.001" min="0" name="weight" required /></label>
        </div>
        <label className="field"><span>Фото</span><input type="file" name="photos" accept="image/*" multiple /></label>
        <Submit className="btn primary">Принять на склад</Submit>
      </form>
    </div>
  );
}