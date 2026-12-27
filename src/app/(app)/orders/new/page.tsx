import { requireUser } from '@/lib/auth';
import { pricing } from '@/lib/quotes';
import { choices } from '@/components/PriceCalculator';
import { createOrder } from '../../actions';
import Submit from '@/components/Submit';
import OrderEstimate from '@/components/OrderEstimate';
import { Flash, Title } from '@/components/ui';

export default async function NewOrderPage({ searchParams }: { searchParams: { error?: string } }) {
  const u = await requireUser(),
    data = await pricing(u.id),
    s = data.s;
  return (
    <>
      <Title>Выкуп по ссылке</Title>
      <form action={createOrder} className="stack">
        <Flash error={searchParams.error} />
        <label className="field">
          <span>Ссылка на товар *</span>
          <input type="url" name="url" placeholder="https://" required pattern="https://.*" />
          <span className="xs">Taobao, Tmall, 1688, Weidian, Pinduoduo, JD, Poizon</span>
        </label>
        <div className="inline-form">
          <label className="field">
            <span>Размер</span>
            <input type="text" name="size" placeholder="Например: 42 или XL" autoComplete="off" />
          </label>
          <label className="field">
            <span>Цвет</span>
            <input type="text" name="color" placeholder="Например: чёрный" autoComplete="off" />
          </label>
        </div>
        <div className="inline-form">
          <label className="field">
            <span>Стоимость за 1 шт. *</span>
            <input type="number" name="price_cny" min="0.01" step="0.01" inputMode="decimal" placeholder="Например: 299" required />
          </label>
          <label className="field">
            <span>Количество *</span>
            <input type="number" name="qty" defaultValue={1} min={1} step={1} inputMode="numeric" required />
          </label>
        </div>
        <p className="xs muted" style={{ marginTop: -2 }}>
          Цена со страницы товара. Менеджер проверит её и пришлёт точный расчёт в рублях.
        </p>
        <OrderEstimate choices={choices(data)} />
        <label className="field">
          <span>Комментарий менеджеру</span>
          <textarea name="comment" placeholder="Пожелания по заказу" />
        </label>
        <Submit>Отправить на расчёт</Submit>
        <p className="small muted">
          Скопируйте ссылку в приложении магазина («Поделиться» → «Скопировать ссылку»). Менеджер рассчитает цену по курсу {s.cny_rate}
          . Комиссия и страховка входят в расчёт выкупа. Оплата — после расчёта, с баланса.
        </p>
      </form>
    </>
  );
}
