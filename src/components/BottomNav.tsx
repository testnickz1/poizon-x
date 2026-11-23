'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, ShoppingBag, Package, Truck, Menu } from 'lucide-react';

const TABS = [
  { href: '/home', label: 'Обзор', Icon: LayoutDashboard },
  { href: '/orders', label: 'Заказы', Icon: ShoppingBag },
  { href: '/warehouse', label: 'Склад', Icon: Package },
  { href: '/shipments', label: 'Отправления', Icon: Truck },
  { href: '/more', label: 'Ещё', Icon: Menu },
];

export default function BottomNav() {
  const path = usePathname();
  return (
    <nav className="bottom-nav">
      <div>
        {TABS.map(({ href, label, Icon }) => (
          <Link key={href} href={href} className={path === href || path.startsWith(href + '/') ? 'active' : ''}>
            <Icon size={22} />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}