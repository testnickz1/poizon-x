import { SearchX } from 'lucide-react';
import { Empty } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="app">
      <Empty
        icon={<SearchX />}
        title="Страница не найдена"
        text="Возможно, ссылка устарела или у вас нет доступа к этой записи."
        href="/home"
        action="На главную"
      />
    </div>
  );
}