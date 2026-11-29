'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { decodeStaffPath } from '@/lib/staffLink';

type TgWebApp = {
  ready: () => void;
  expand: () => void;
  initDataUnsafe?: { start_param?: string };
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
};

const tgApp = () => (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;

/**
 * Инициализация Telegram WebApp SDK: ready/expand и цвета под тему.
 * Плюс переход по ссылке из уведомления менеджеру (t.me/<бот>?startapp=…): параметр запоминаем,
 * а когда пользователь вошёл и попал на /home — открываем нужный заказ в админке.
 */
export default function TgInit() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const tg = tgApp();
    if (!tg) return;
    const css = getComputedStyle(document.documentElement);
    const bg = css.getPropertyValue('--bg').trim() || '#061317';
    const elev = css.getPropertyValue('--bg-elev').trim() || bg;
    try {
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.(bg);
      tg.setBackgroundColor?.(bg);
      tg.setBottomBarColor?.(elev);
    } catch {
      /* старые версии клиента */
    }

    // Запоминаем цель из ссылки, но только один раз для каждого параметра (чтобы перезагрузка не уводила снова)
    try {
      const sp = tg.initDataUnsafe?.start_param;
      const target = sp ? decodeStaffPath(sp) : null;
      if (sp && target && sessionStorage.getItem('px_go_done') !== sp) {
        sessionStorage.setItem('px_go', target.path);
        sessionStorage.setItem('px_go_param', sp);
      }
    } catch {
      /* sessionStorage недоступен */
    }
  }, []);

  useEffect(() => {
    if (pathname !== '/home') return;
    try {
      const go = sessionStorage.getItem('px_go');
      if (!go) return;
      sessionStorage.removeItem('px_go');
      const sp = sessionStorage.getItem('px_go_param');
      if (sp) sessionStorage.setItem('px_go_done', sp);
      router.replace(go);
    } catch {
      /* sessionStorage недоступен */
    }
  }, [pathname, router]);

  return null;
}
