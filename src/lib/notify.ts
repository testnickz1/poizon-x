import { db } from './db';
import { APP_URL, BOT_USERNAME } from './config';
import { encodeStaffPath, decodeStaffPath } from './staffLink';
import { tgApi } from './telegram';

/** Уведомление клиенту. Ошибки Telegram не ломают основное действие. */
export async function notify(userId: string, text: string, path = '/home') {
  try {
    const { data } = await db().from('users').select('telegram_id,notify').eq('id', userId).maybeSingle();
    if (!data?.telegram_id || !data.notify) return;
    await tgApi('sendMessage', {
      chat_id: data.telegram_id,
      text,
      reply_markup: APP_URL
        ? { inline_keyboard: [[{ text: 'Открыть приложение', web_app: { url: APP_URL + path } }]] }
        : undefined,
    });
  } catch (e) {
    console.error('notify failed', e);
  }
}

/**
 * Кому слать уведомления о заказах: чаты из TELEGRAM_STAFF_CHAT_ID (через запятую; группа или личный ID),
 * а если он не задан — все менеджеры и админы с привязанным Telegram, у которых включены уведомления.
 */
async function staffTargets(): Promise<string[]> {
  const fromEnv = (process.env.TELEGRAM_STAFF_CHAT_ID ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromEnv.length > 0) return Array.from(new Set(fromEnv));
  const { data } = await db().from('users').select('telegram_id,notify').in('role', ['manager', 'admin']).not('telegram_id', 'is', null);
  return Array.from(new Set((data ?? []).filter((u) => u.notify !== false).map((u) => String(u.telegram_id))));
}

export { encodeStaffPath, decodeStaffPath };

/**
 * Уведомление менеджерам. Если передан path (например, /admin/orders/<id>), под сообщением будет кнопка:
 * в личном чате она открывает админку прямо в Telegram (вход автоматический); в группе Telegram не разрешает кнопки Mini App,
 * поэтому там кнопка — прямая ссылка на Mini App бота (t.me/<бот>?startapp=…): приложение открывается за одно нажатие
 * и само переходит на нужный заказ.
 */
export async function notifyStaff(text: string, path?: string, label = 'Открыть в админке') {
  try {
    const targets = await staffTargets();
    if (targets.length === 0) return;
    const url = APP_URL && path ? APP_URL + path : '';
    const code = path ? encodeStaffPath(path) : null;
    // Для групп: прямая ссылка на Mini App бота. Если имя бота не задано — обычная ссылка на страницу.
    const groupUrl = BOT_USERNAME && code ? `https://t.me/${BOT_USERNAME}?startapp=${code}` : url;
    await Promise.all(
      targets.map(async (chat) => {
        try {
          const isPrivate = /^\d+$/.test(chat); // личные чаты имеют положительный ID, группы — отрицательный
          const reply_markup = url
            ? { inline_keyboard: [[isPrivate ? { text: label, web_app: { url } } : { text: label, url: groupUrl }]] }
            : undefined;
          const res = await tgApi('sendMessage', { chat_id: chat, text, reply_markup });
          // Если кнопку Mini App Telegram не принял, шлём то же сообщение с обычной ссылкой, чтобы менеджер не остался без уведомления
          if (!res?.ok && reply_markup) {
            await tgApi('sendMessage', { chat_id: chat, text: `${text}\n${url}` });
          }
        } catch (e) {
          console.error('notifyStaff failed for chat', chat, e); // сбой одного чата не мешает остальным
        }
      }),
    );
  } catch (e) {
    console.error('notifyStaff failed', e);
  }
}
