'use client';

import { useEffect, useState } from 'react';
import { Calculator } from 'lucide-react';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);
const fmtCny = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

/** Примерная стоимость в рублях: цена × количество × курс + комиссия. Пересчитывается при вводе в форме. */
export default function OrderEstimate({ rate }: { rate: number }) {
  const [price, setPrice] = useState(0);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    const form = document.querySelector('form');
    if (!form) return;
    const read = () => {
      const p = Number(String((form.elements.namedItem('price_cny') as HTMLInputElement | null)?.value ?? '').replace(',', '.'));
      const q = Math.floor(Number((form.elements.namedItem('qty') as HTMLInputElement | null)?.value ?? 1));
      setPrice(Number.isFinite(p) && p > 0 ? p : 0);
      setQty(Number.isFinite(q) && q >= 1 ? q : 1);
    };
    read();
    form.addEventListener('input', read);
    return () => form.removeEventListener('input', read);
  }, []);

  const total = price * qty * rate;

  return (
    <div className="card estimate" aria-live="polite">
      <div className="row between">
        <span className="small muted row" style={{ gap: 6 }}>
          <Calculator size={15} /> Примерная стоимость товара
        </span>
        <b className="estimate-sum">{price > 0 ? `≈ ${fmt(total)} ₽` : '—'}</b>
      </div>
      <p className="xs muted" style={{ marginTop: 4 }}>
        {price > 0
          ? `¥${fmtCny(price)} × ${qty} шт. × курс ${rate}`
          : 'Введите стоимость товара, чтобы увидеть расчёт.'}{' '}
        Комиссия, страховка и доставка добавляются позже, когда товар придёт на склад. Точную сумму подтвердит менеджер.
      </p>
    </div>
  );
}