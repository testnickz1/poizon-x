import { db } from './db';
import { APP_URL } from './config';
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

/** Уведомление чату менеджеров. */
export async function notifyStaff(text: string) {
  try {
    const chat = process.env.TELEGRAM_STAFF_CHAT_ID;
    if (!chat) return;
    await tgApi('sendMessage', { chat_id: chat, text });
  } catch (e) {
    console.error('notifyStaff failed', e);
  }
}
