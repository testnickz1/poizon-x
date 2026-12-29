import PlanBanner from '@/components/PlanBanner';
import Link from 'next/link';
import { ShoppingBag, Send, Calculator, MessageCircle, Megaphone, Wallet, MapPin, Inbox, Gift } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { clientCode, SUPPORT_LINK, CHANNEL } from '@/lib/config';
import { money, ORDER_STATUS, SHIPMENT_STATUS, ACTIVE_ORDER_STATUSES, ACTIVE_SHIPMENT_STATUSES, kg } from '@/lib/format';
import { tierOf, loadTiers } from '@/lib/loyalty';
import { countOpenGrants } from '@/lib/cases';
import Copy from '@/components/Copy';
import { Badge, Empty } from '@/components/ui';

export default async function HomePage() {
  const u = await requireUser();
  const code = clientCode(u.client_no);
  const { tier, next, progress } = tierOf(u.spent_rub, await loadTiers());

  const [orders, shipments, stock, ordersCount, openGifts] = await Promise.all([
    db().from('orders').select('id,no,title,url,status').eq('user_id', u.id).in('status', ACTIVE_ORDER_STATUSES).order('created_at', { ascending: false }).limit(5),
    db().from('shipments').select('id,no,status,weight_kg').eq('user_id', u.id).in('status', ACTIVE_SHIPMENT_STATUSES).order('created_at', { ascending: false }).limit(5),
    db().from('parcels').select('id', { count: 'exact', head: true }).eq('user_id', u.id).eq('status', 'in_stock'),
    db().from('orders').select('id', { count: 'exact', head: true }).eq('user_id', u.id).in('status', ACTIVE_ORDER_STATUSES),
    countOpenGrants(u.id),
  ]);

  const work = [
    ...(orders.data ?? []).map((o) => ({
      key: 'o' + o.id,
      href: `/orders/${o.id}`,
      title: `Заказ #${o.no}`,
      sub: o.title || o.url,
      st: ORDER_STATUS[o.status],
    })),
    ...(shipments.data ?? []).map((s) => ({
      key: 's' + s.id,
      href: `/shipments/${s.id}`,
      title: `Отправление #${s.no}`,
      sub: s.weight_kg ? kg(s.weight_kg) : 'Отправка в РФ',
      st: SHIPMENT_STATUS[s.status],
    })),
  ].slice(0, 5);

  return (
    <div className="stack">
      <div className="row">
        <div className="avatar">{(u.name || '?').trim().charAt(0).toUpperCase()}</div>
        <div className="grow">
          <h2>Привет, {u.name || 'друг'}</h2>
          <div className="row small muted" style={{ gap: 8 }}>
            <span>
              Личный номер <b className="code" style={{ color: 'var(--text)' }}>{code}</b>
            </span>
            <Copy text={code} />
          </div>
        </div>
      </div>

      {openGifts > 0 && (
        <Link href="/cases" className="gift-banner">
          <div className="gi"><Gift size={24} /></div>
          <div className="grow">
            <b>Вам доступен подарок</b>
            <div className="small muted">{openGifts > 1 ? `Кейсов: ${openGifts}. ` : ''}Откройте кейс и получите приз</div>
          </div>
          <b style={{ color: 'var(--accent)' }}>Открыть</b>
        </Link>
      )}

      <div className="card balance">
        <div className="small muted">Баланс</div>
        <div className="sum">{money(u.balance)}</div>
        <div className="small" style={{ marginTop: 6 }}>
          {tier.name} · {tier.pct}%
        </div>
        <div className="progress">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="xs muted">
          {next
            ? `Выкуплено ${money(u.spent_rub)} из ${money(next.from)} до уровня «${next.name}»: кешбэк ${next.pct}%`
            : `Максимальный уровень: кешбэк ${tier.pct}% от стоимости товара`}
        </div>
        <div className="row mt">
          <Link href="/more/balance" className="btn primary grow">
            <Wallet size={16} /> Пополнить
          </Link>
          <Link href="/more/warehouse-address" className="btn grow">
            <MapPin size={16} /> Адрес склада
          </Link>
        </div>
      </div>

      <PlanBanner user={u.id} />

      <div className="tiles">
        <Link href="/orders/new" className="tile">
          <ShoppingBag size={24} /> Выкуп по ссылке
        </Link>
        <Link href="/shipments/new" className="tile">
          <Send size={24} /> Отправить
        </Link>
        <Link href="/calculator" className="tile">
          <Calculator size={24} /> Калькулятор
        </Link>
      </div>

      <h2 style={{ marginTop: 2 }}>Сейчас в работе</h2>
      {work.length === 0 ? (
        <Empty icon={<Inbox />} title="Пока ничего в работе" text="Вставьте ссылку на товар — мы выкупим его и доставим" href="/orders/new" action="Выкуп по ссылке" />
      ) : (
        <div className="list">
          {work.map((w) => (
            <Link key={w.key} href={w.href} className="card link row between">
              <div className="grow">
                <b>{w.title}</b>
                <div className="small muted ellipsis">{w.sub}</div>
              </div>
              <Badge tone={w.st.tone}>{w.st.label}</Badge>
            </Link>
          ))}
        </div>
      )}

      <div className="counters">
        <Link href="/warehouse" className="card counter">
          <div className="n">{stock.count ?? 0}</div>
          <div className="small muted">Товаров на складе</div>
        </Link>
        <Link href="/orders" className="card counter">
          <div className="n">{ordersCount.count ?? 0}</div>
          <div className="small muted">Заказов в работе</div>
        </Link>
      </div>

      {(SUPPORT_LINK || CHANNEL) && (
        <div className="counters">
          {SUPPORT_LINK && (
            <a href={SUPPORT_LINK} target="_blank" rel="noreferrer" className="card row">
              <MessageCircle size={20} color="var(--accent)" /> <b>Поддержка</b>
            </a>
          )}
          {CHANNEL && (
            <a href={CHANNEL} target="_blank" rel="noreferrer" className="card row">
              <Megaphone size={20} color="var(--accent)" /> <b>Наш канал</b>
            </a>
          )}
        </div>
      )}
    </div>
  );
}