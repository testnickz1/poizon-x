// Отправка писем через SMTP (по умолчанию Gmail: нужен «пароль приложения», см. .env.example).
// Пока SMTP_USER / SMTP_PASS не заданы, отправка выключена и подтверждение почты не требуется (приложение работает как раньше).
import nodemailer, { type Transporter } from 'nodemailer';
import { BRAND } from './config';

export const mailEnabled = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

let transporter: Transporter | null = null;
function tx() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

/** true — письмо принято почтовым сервером. Ошибки не пробрасываем: вызывающий решает, что показать пользователю. */
export async function sendMail(to: string, subject: string, text: string, html?: string): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    await tx().sendMail({ from: process.env.MAIL_FROM || `${BRAND} <${process.env.SMTP_USER}>`, to, subject, text, html });
    return true;
  } catch (e) {
    console.error('sendMail failed', e);
    return false;
  }
}
