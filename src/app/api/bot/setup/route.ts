import { NextResponse } from 'next/server';
import { tgApi } from '@/lib/telegram';
import { APP_URL, BRAND } from '@/lib/config';

export const dynamic = 'force-dynamic';

/** Вызвать один раз: GET /api/bot/setup?key={TELEGRAM_WEBHOOK_SECRET} */
export async function GET(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const key = new URL(req.url).searchParams.get('key');
  if (!secret || key !== secret) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  if (!APP_URL) return NextResponse.json({ ok: false, error: 'NEXT_PUBLIC_APP_URL не задан' }, { status: 500 });

  const webhook = await tgApi('setWebhook', {
    url: `${APP_URL}/api/bot`,
    secret_token: secret,
    allowed_updates: ['message'],
  });
  const menu = await tgApi('setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: `${APP_URL}/login` } },
  });
  const commands = await tgApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Открыть приложение' },
      { command: 'help', description: 'Как это работает' },
    ],
  });
  const description = await tgApi('setMyDescription', {
    description:
      `${BRAND} — выкуп и доставка товаров из Китая в Россию.\n\n` +
      '🛍 Taobao, Tmall, 1688, Weidian, Pinduoduo, JD, Poizon\n' +
      '📦 Склад в Китае и личный номер\n' +
      '🧮 Калькулятор цены в приложении\n\n' +
      'Нажмите «Старт», чтобы начать.',
  });
  const shortDescription = await tgApi('setMyShortDescription', {
    short_description: `${BRAND}: выкуп и доставка из Китая 🇨🇳 → 🇷🇺`,
  });
  return NextResponse.json({ webhook, menu, commands, description, shortDescription });
}