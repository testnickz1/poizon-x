import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Tone } from '@/lib/format';

export function Title({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="page-title">
      <h1>{children}</h1>
      {action}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Tabs({ items }: { items: { href: string; label: ReactNode; active: boolean }[] }) {
  return (
    <div className="tabs">
      {items.map((t) => (
        <Link key={t.href} href={t.href} className={t.active ? 'active' : ''}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export function Empty({
  icon,
  title,
  text,
  href,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="card empty">
      <div className="ico">{icon}</div>
      <h3>{title}</h3>
      <p className="muted small">{text}</p>
      {href && action && (
        <Link href={href} className="btn primary">
          {action}
        </Link>
      )}
    </div>
  );
}

export function Flash({ error, success }: { error?: string; success?: string }) {
  if (!error && !success) return null;
  return <div className={`alert ${error ? 'error' : 'success'}`}>{error || success}</div>;
}

export function Photos({ urls }: { urls?: string[] | null }) {
  if (!urls || urls.length === 0) return null;
  return (
    <div className="photos">
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt="Фото" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

export function Timeline({ steps, current }: { steps: { key: string; label: string }[]; current: string }) {
  const idx = steps.findIndex((s) => s.key === current);
  return (
    <ul className="timeline">
      {steps.map((s, i) => (
        <li key={s.key} className={i < idx ? 'done' : i === idx ? 'done current' : ''}>
          {s.label}
        </li>
      ))}
    </ul>
  );
}

export function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <span>{children}</span>
    </div>
  );
}
/** Верхний переключатель объединённой вкладки: Заказы · Склад · Отправления. */
export function Sections({ active }: { active: 'orders' | 'warehouse' | 'shipments' }) {
  const items = [
    { key: 'orders', href: '/orders', label: 'Заказы' },
    { key: 'warehouse', href: '/warehouse', label: 'Склад' },
    { key: 'shipments', href: '/shipments', label: 'Отправления' },
  ];
  return (
    <div className="sections">
      {items.map((i) => (
        <Link key={i.key} href={i.href} className={i.key === active ? 'active' : ''}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}