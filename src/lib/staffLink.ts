// Ссылки на заказы для менеджеров: страница админки <-> короткий параметр ссылки на бота/Mini App.
// Чистая логика без БД и серверных модулей: используется и на сервере, и в браузере (TgInit).

const STAFF_KINDS: Record<string, { prefix: string; label: string }> = {
  o: { prefix: '/admin/orders/', label: 'заказ' },
  s: { prefix: '/admin/shipments/', label: 'отправление' },
  u: { prefix: '/admin/users/', label: 'клиента' },
};

/** Путь админки → короткий параметр (в параметре Telegram — до 64 символов: буквы, цифры, _ и -). */
export function encodeStaffPath(path: string): string | null {
  const m = /^\/admin\/(orders|shipments|users)\/([0-9a-f-]{36})$/i.exec(path);
  if (m) return `${m[1][0]}_${m[2].replace(/-/g, '')}`;
  if (path === '/admin/topups') return 't';
  return null;
}

/** Обратное преобразование: параметр → путь в админке и название для кнопки. */
export function decodeStaffPath(code: string): { path: string; label: string } | null {
  if (code === 't') return { path: '/admin/topups', label: 'пополнения' };
  const m = /^([osu])_([0-9a-f]{32})$/i.exec(code);
  if (!m) return null;
  const h = m[2].toLowerCase();
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  const kind = STAFF_KINDS[m[1].toLowerCase()];
  return { path: kind.prefix + id, label: kind.label };
}
