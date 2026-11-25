import { NextResponse } from 'next/server';
import { tgApi } from '@/lib/telegram';
import { APP_URL, BRAND, CHANNEL, MANAGER, SUPPORT_CHAT } from '@/lib/config';

export const dynamic = 'force-dynamic';

type Update = { message?: { chat: { id: number; type: string }; text?: string } };

const tgLink = (v: string) => (v.startsWith('http') ? v : `https://t.me/${v.replace(/^@/, '')}`);

function extraButtons() {
  const row: { text: string; url: string }[] = [];
  if (MANAGER) row.push({ text: '💬 Менеджер', url: tgLink(MANAGER) });
  if (SUPPORT_CHAT) row.push({ text: '🛟 Поддержка', url: tgLink(SUPPORT_CHAT) });
  if (CHANNEL) row.push({ text: '📣 Канал', url: tgLink(CHANNEL) });
  return row.length ? [row] : [];
}

const WELCOME =
  `<b>Добро пожаловать в ${BRAND}!</b> 🛍\n\n` +
  'Выкупаем и доставляем товары из Китая в Россию:\n' +
  '▫️ Taobao · Tmall · 1688\n' +
  '▫️ Weidian · Pinduoduo · JD · Poizon\n\n' +
  '📦 Принимаем ваши посылки на складе в Китае\n' +
  '🚚 Отправляем в Россию по честным тарифам\n' +
  '🧮 Калькулятор цены прямо в приложении\n\n' +
  '<i>Личный номер выдадим сразу после входа.</i>';

const HELP =
  `<b>Как это работает</b>\n\n` +
  '1️⃣ Откройте приложение и войдите — получите личный номер.\n' +
  '2️⃣ Вставьте ссылку на товар в «Выкуп по ссылке» или отправьте посылку на наш склад.\n' +
  '3️⃣ Оплатите товар с баланса — мы выкупим и примем на складе.\n' +
  '4️⃣ Закажите отправление в Россию и отслеживайте трек.\n\n' +
  'Команды: /start — открыть приложение, /help — эта подсказка.';

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const update = (await req.json().catch(() => ({}))) as Update;
  const msg = update.message;
  const text = msg?.text?.trim() ?? '';
  if (!msg || msg.chat.type !== 'private') return NextResponse.json({ ok: true });

  const isStart = text === '/start' || text.startsWith('/start ');
  const isHelp = text === '/help' || text.startsWith('/help@');

  if (isStart || isHelp) {
    const param = isStart ? (text.split(/\s+/)[1] ?? '') : '';
    const m = /^ref_(\d+)$/.exec(param);
    const url = `${APP_URL}/login${m ? `?ref=${m[1]}` : ''}`;
    const reply_markup = {
      inline_keyboard: [[{ text: '🚀 Открыть приложение', web_app: { url } }], ...extraButtons()],
    };
    try {
      if (isStart) {
        const res = await tgApi('sendPhoto', {
          chat_id: msg.chat.id,
          photo: `${APP_URL}/logo.jpg`,
          caption: WELCOME,
          parse_mode: 'HTML',
          reply_markup,
        });
        if (!res?.ok) {
          await tgApi('sendMessage', { chat_id: msg.chat.id, text: WELCOME, parse_mode: 'HTML', reply_markup });
        }
      } else {
        await tgApi('sendMessage', { chat_id: msg.chat.id, text: HELP, parse_mode: 'HTML', reply_markup });
      }
    } catch (e) {
      console.error('bot reply failed', e);
    }
  }
  return NextResponse.json({ ok: true });
}
