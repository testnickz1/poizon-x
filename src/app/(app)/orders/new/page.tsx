import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { createOrder } from '../../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

export default async function NewOrderPage({ searchParams }: { searchParams: { error?: string } }) {
  await requireUser();
  const s = await getSettings();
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
        <label className="field">
          <span>Размер / цвет / вариант</span>
          <input type="text" name="variant" placeholder="Например: чёрный, размер 42" />
        </label>
        <label className="field">
          <span>Количество</span>
          <input type="number" name="qty" defaultValue={1} min={1} step={1} required />
        </label>
        <label className="field">
          <span>Комментарий менеджеру</span>
          <textarea name="comment" placeholder="Пожелания по заказу" />
        </label>
        <Submit>Отправить на расчёт</Submit>
        <p className="small muted">
          Скопируйте ссылку в приложении магазина («Поделиться» → «Скопировать ссылку»). Менеджер рассчитает цену по курсу {s.cny_rate} с комиссией. Оплата — после расчёта, с баланса.
        </p>
      </form>
    </>
  );
}