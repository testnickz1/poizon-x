'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Package, Menu, Sparkles } from 'lucide-react';

// «Заказы» объединяют заказы, склад и отправления — все три раздела подсвечивают одну вкладку.
const TABS = [
  { href: '/home', label: 'Обзор', Icon: LayoutDashboard, match: ['/home'] },
  { href: '/orders', label: 'Заказы', Icon: Package, match: ['/orders', '/warehouse', '/shipments'] },
  { href: '/plans', label: 'Подписки', Icon: Sparkles, match: ['/plans'] },
  { href: '/more', label: 'Ещё', Icon: Menu, match: ['/more'] },
];

export default function BottomNav() {
  const path = usePathname();
  return (
    <nav className="bottom-nav">
      <div>
        {TABS.map(({ href, label, Icon, match }) => (
          <Link key={href} href={href} className={match.some((m) => path === m || path.startsWith(m + '/')) ? 'active' : ''}>
            <Icon size={22} />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}