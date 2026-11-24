'use client';

import { useEffect, useRef } from 'react';

// Стикеры бренда на фоне. Двигаются медленнее контента (параллакс) вместе с прокруткой пользователя
// и едва заметно покачиваются. При «уменьшенной анимации» в системе остаются статичными.
type Item = { n: string; x: number; y: number; s: number; r: number; k: number; d: number };

const ITEMS: Item[] = [
  { n: 'santa', x: 72, y: 58, s: 104, r: -8, k: 0.1, d: 13 },
  { n: 'vibes', x: 1, y: 62, s: 84, r: -6, k: 0.2, d: 11 },
  { n: 'script', x: 2, y: 260, s: 112, r: 6, k: 0.16, d: 15 },
  { n: 'snow', x: 82, y: 290, s: 60, r: 14, k: 0.28, d: 9 },
  { n: 'gift', x: 66, y: 450, s: 64, r: 10, k: 0.3, d: 10 },
  { n: 'x', x: 6, y: 520, s: 80, r: -12, k: 0.14, d: 14 },
  { n: 'tree', x: 80, y: 620, s: 76, r: 5, k: 0.22, d: 12 },
  { n: 'bubble', x: 26, y: 690, s: 92, r: -5, k: 0.18, d: 16 },
];

export default function StickerBackground() {
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;

    const place = () => {
      raf = 0;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const wide = vw >= 700; // на широком экране стикеры уходят к краям, подальше от колонки приложения
      const span = vh + 260; // запас по 130 px сверху и снизу: стикер появляется и исчезает за краем экрана
      const sy = reduce ? 0 : window.scrollY;
      ITEMS.forEach((it, i) => {
        const el = refs.current[i];
        if (!el) return;
        const xp = wide ? (it.x < 50 ? it.x * 0.34 : 100 - (100 - it.x) * 0.34) : it.x;
        const y = ((((it.y * (vh / 800) + 130 - sy * it.k) % span) + span) % span) - 130;
        el.style.transform = `translate3d(${(xp / 100) * vw}px, ${y}px, 0)`;
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(place);
    };

    place();
    window.addEventListener('resize', schedule);
    if (!reduce) window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="stickers" aria-hidden="true">
      {ITEMS.map((it, i) => (
        <div
          key={it.n}
          className="sticker"
          ref={(el) => {
            refs.current[i] = el;
          }}
          style={{ width: `min(${it.s}px, 24vw)`, transform: 'translate3d(-200px,0,0)' }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/stickers/${it.n}.webp`}
            alt=""
            draggable={false}
            style={{ ['--r' as string]: `${it.r}deg`, animationDuration: `${it.d}s`, animationDelay: `-${(i * 1.7).toFixed(1)}s` }}
          />
        </div>
      ))}
    </div>
  );
}