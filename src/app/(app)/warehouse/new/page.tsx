import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { clientCode } from '@/lib/config';
import { createSelfParcel } from '../../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

export default async function NewParcelPage({ searchParams }: { searchParams: { error?: string } }) {
  const u = await requireUser();
  return (
    <>
      <Title>Самовыкуп</Title>
      <form action={createSelfParcel} className="stack">
        <Flash error={searchParams.error} />
        <div className="card small muted">
          Купили товар сами? Укажите ваш личный номер <b style={{ color: 'var(--text)' }}>{clientCode(u.client_no)}</b> в адресе получателя — см.{' '}
          <Link href="/more/warehouse-address" style={{ color: 'var(--accent)' }}>адрес склада</Link>. Затем добавьте трек-номер, и мы ждём посылку.
        </div>
        <label className="field">
          <span>Что заказали *</span>
          <input type="text" name="title" placeholder="Например: кроссовки Nike" required />
        </label>
        <label className="field">
          <span>Трек-номер по Китаю *</span>
          <input type="text" name="track" required />
        </label>
        <label className="field">
          <span>Комментарий</span>
          <textarea name="comment" />
        </label>
        <Submit>Добавить посылку</Submit>
      </form>
    </>
  );
}