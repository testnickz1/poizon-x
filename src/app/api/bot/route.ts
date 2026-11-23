import { NextResponse } from 'next/server';
import { tgApi } from '@/lib/telegram';
import { APP_URL, BRAND } from '@/lib/config';

export const dynamic = 'force-dynamic';

type Update = { message?: { chat: { id: number; type: string }; text?: string } };

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const update = (await req.json().catch(() => ({}))) as Update;
  const msg = update.message;
  const text = msg?.text?.trim() ?? '';

  if (msg && msg.chat.type === 'private' && (text === '/start' || text.startsWith('/start '))) {
    const param = text.split(/\s+/)[1] ?? '';
    const m = /^ref_(\d+)$/.exec(param);
    const url = `${APP_URL}/login${m ? `?ref=${m[1]}` : ''}`;
    try {
      await tgApi('sendMessage', {
        chat_id: msg.chat.id,
        text:
          `Добро пожаловать в ${BRAND}!\n\n` +
          'Выкупаем и доставляем товары с китайских площадок: Taobao, Tmall, 1688, Weidian, Pinduoduo, JD, Poizon. ' +
          'Принимаем ваши посылки на складе в Китае и отправляем в Россию.\n\n' +
          'Личный номер выдадим сразу.',
        reply_markup: { inline_keyboard: [[{ text: 'Открыть приложение', web_app: { url } }]] },
      });
    } catch (e) {
      console.error('bot /start failed', e);
    }
  }
  return NextResponse.json({ ok: true });
}