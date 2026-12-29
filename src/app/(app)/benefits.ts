'use server';
import { rateLimited } from '@/lib/rateLimit';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { fail, str, num } from '@/lib/forms';
import { calculate, pricing } from '@/lib/quotes';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
export async function subscribe(fd: FormData) {
  const u = await requireUser();
  const { error } = await db().rpc('px_subscribe', {
    who: u.id,
    request_id: str(fd, 'request'),
    tariff: str(fd, 'plan'),
    revision: num(fd, 'version'),
  });
  if (error) fail('/plans', 'Проверьте баланс, действующий период и цену подписки');
  revalidatePath('/', 'layout');
  redirect('/plans');
}
export async function preview(
  priceCny: number,
  qty: number,
  weightKg: number,
  currency: 'CNY' | 'RUB',
  category: string,
  tariffId: string,
  others: import('@/lib/pricing').Position[],
  selection: import('@/lib/quotes').Options,
) {
  const user = await requireUser();
  if (rateLimited('preview:' + user.id, 120, 60000)) return null;
  try {
    const data = await pricing(user.id);
    const { options, e, lines, standardFee, standardInsurance } = calculate(
      data,
      { priceCny, qty, weightKg, currency, category, tariffId },
      data.s.px_cover,
      data.s.px_handling,
      others,
      selection,
    );
    return {
      options,
      lines,
      standardFee,
      standardInsurance,
      goods: e.goods,
      unknown: e.commissionPerKg && (!weightKg || others.length > 0),
    };
  } catch {
    return null;
  }
}
