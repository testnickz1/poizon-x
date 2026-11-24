'use client';

import { useEffect } from 'react';

// Волна от места нажатия на всех интерактивных элементах (кнопки, плитки, вкладки, пункты меню).
const SELECTOR = '.btn, .tile, .tg-card, .copy, .tabs a, .sections a, .seg button, .bottom-nav a, .card.link, .menu > a, .menu form > button, .admin-nav a, .chip';

export default function Fx() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = (e.target as Element | null)?.closest(SELECTOR) as HTMLElement | null;
      if (!target || (target as HTMLButtonElement).disabled) return;
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.6;
      const span = document.createElement('span');
      span.className = 'ripple';
      span.style.width = span.style.height = `${size}px`;
      span.style.left = `${e.clientX - rect.left - size / 2}px`;
      span.style.top = `${e.clientY - rect.top - size / 2}px`;
      target.appendChild(span);
      span.addEventListener('animationend', () => span.remove(), { once: true });
      setTimeout(() => span.remove(), 900);
    };
    document.addEventListener('pointerdown', onDown, { passive: true });
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);
  return null;
}