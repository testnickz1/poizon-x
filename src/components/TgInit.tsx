'use client';

import { useEffect } from 'react';

type TgWebApp = {
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
};

/** Инициализация Telegram WebApp SDK: ready/expand и цвета под тему. */
export default function TgInit() {
  useEffect(() => {
    const tg = (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;
    if (!tg) return;
    const css = getComputedStyle(document.documentElement);
    const bg = css.getPropertyValue('--bg').trim() || '#0e0f13';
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
  }, []);
  return null;
}