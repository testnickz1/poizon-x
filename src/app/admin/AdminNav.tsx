'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function AdminNav({ items }: { items: { href: string; label: string; badge?: number }[] }) {
  const path = usePathname();
  return (
    <nav className="admin-nav">
      {items.map((i) => {
        const active = i.href === '/admin' ? path === '/admin' : path === i.href || path.startsWith(i.href + '/');
        return (
          <Link key={i.href} href={i.href} className={active ? 'active' : ''}>
            {i.label}
            {i.badge ? <span className="nav-badge">{i.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}