import PlanHistory from '@/components/PlanHistory';
import Link from 'next/link';
import {
  MapPin,
  Warehouse,
  Wallet,
  Gift,
  Bell,
  Send,
  MessageCircle,
  Megaphone,
  ChevronRight,
  Shield,
  LogOut,
  Calculator,
  Sparkles,
  Mail,
  User as UserIcon,
} from 'lucide-react';
import { hasCaseActivity } from '@/lib/cases';
import { requireUser } from '@/lib/auth';
import { clientCode, SUPPORT_LINK, CHANNEL } from '@/lib/config';
import { money } from '@/lib/format';
import { membership } from '@/lib/quotes';
import { toggleNotify } from '../actions';
import { Title } from '@/components/ui';

export default async function MorePage() {
  const u = await requireUser();
  const code = clientCode(u.client_no);
  const period = await membership(u.id);
  const staff = u.role === 'manager' || u.role === 'admin';
  const hasCases = await hasCaseActivity(u.id);

  return (
    <div className="stack">
      <Title>Ещё</Title>
      <PlanHistory user={u.id} />

      <div className="card row">
        <div className="avatar">{(u.name || '?').trim().charAt(0).toUpperCase()}</div>
        <div className="grow">
          <b>
            {u.name} · {code}
          </b>
          <div className="small muted ellipsis">
            {u.email || 'без почты'} · Telegram {u.telegram_id ? 'привязан' : 'не привязан'}
          </div>
        </div>
      </div>

      <h3 className="muted">Аккаунт</h3>
      <div className="card menu">
        <Link href="/calculator">
          <Calculator size={20} />
          <span className="grow">Калькулятор и подписки</span>
          <ChevronRight size={18} />
        </Link>
        <Link href="/more/addresses">
          <MapPin size={20} />
          <span className="grow">Мои адреса доставки</span>
          <ChevronRight size={18} />
        </Link>
        <Link href="/more/warehouse-address">
          <Warehouse size={20} />
          <span className="grow">Адрес склада в Китае ({code})</span>
          <ChevronRight size={18} />
        </Link>
        <Link href="/more/balance">
          <Wallet size={20} />
          <span className="grow">Баланс</span>
          <b>{money(u.balance)}</b>
          <ChevronRight size={18} />
        </Link>
        {hasCases && (
          <Link href="/cases">
            <Sparkles size={20} />
            <span className="grow">Мои кейсы</span>
            <ChevronRight size={18} />
          </Link>
        )}
        <Link href="/more/referral">
          <Gift size={20} />
          <span className="grow">Пригласить друга</span>
          <span className="small muted">{period ? 'X ' + period.plan.code : 'Без подписки'} · Кэшбэк {period?.plan.cashback_pct ?? 0}%</span>
          <ChevronRight size={18} />
        </Link>
        <Link href="/more/profile">
          <UserIcon size={20} />
          <span className="grow">Профиль и безопасность</span>
          <ChevronRight size={18} />
        </Link>
        <Link href="/more/email">
          <Mail size={20} />
          <span className="grow">Почта</span>
          <span className="small muted">{u.email_verified_at ? 'подтверждена' : u.email ? 'не подтверждена' : 'не указана'}</span>
          <ChevronRight size={18} />
        </Link>
        <form action={toggleNotify} style={{ display: 'contents' }}>
          <button type="submit">
            <Bell size={20} />
            <span className="grow">Уведомления в Telegram</span>
            <b style={{ color: u.notify ? 'var(--ok)' : 'var(--muted)' }}>{u.notify ? 'Вкл' : 'Выкл'}</b>
          </button>
        </form>
        <div style={{ cursor: 'default' }}>
          <Send size={20} />
          <span className="grow">Telegram</span>
          <span className="muted">{u.telegram_username ? `@${u.telegram_username}` : 'не привязан'}</span>
        </div>
      </div>

      {(SUPPORT_LINK || CHANNEL) && (
        <>
          <h3 className="muted">Помощь</h3>
          <div className="card menu">
            {SUPPORT_LINK && (
              <a href={SUPPORT_LINK} target="_blank" rel="noreferrer">
                <MessageCircle size={20} />
                <span className="grow">Поддержка</span>
                <ChevronRight size={18} />
              </a>
            )}
            {CHANNEL && (
              <a href={CHANNEL} target="_blank" rel="noreferrer">
                <Megaphone size={20} />
                <span className="grow">Наш канал</span>
                <ChevronRight size={18} />
              </a>
            )}
          </div>
        </>
      )}

      {staff && (
        <Link href="/admin" className="btn block">
          <Shield size={18} /> Админка
        </Link>
      )}

      <form action="/api/auth/logout" method="post">
        <button type="submit" className="btn ghost block">
          <LogOut size={18} /> Выйти
        </button>
      </form>
    </div>
  );
}
