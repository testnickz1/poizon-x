'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { done, fail, str } from '@/lib/forms';
import { getAddress, parseAddress, updateAddress } from '@/lib/profile';

/** Изменение адреса (Update из CRUD). Те же проверки, что и у PATCH /api/addresses/{id}. */
export async function updateAddressForm(fd: FormData) {
  const u = await requireUser();
  const back = '/more/addresses';
  const id = str(fd, 'id');
  const current = await getAddress(u.id, id);
  if (!current) fail(back, 'Адрес не найден');
  const p = parseAddress({ recipient: str(fd, 'recipient'), phone: str(fd, 'phone'), city: str(fd, 'city'), address: str(fd, 'address') }, current);
  if (!p.ok) fail(back, p.error);
  await updateAddress(u.id, id, p.row);
  revalidatePath(back);
  done(back, 'Адрес изменён');
}
