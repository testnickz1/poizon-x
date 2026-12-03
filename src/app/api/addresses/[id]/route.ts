import { authed, err, isUuid, NEED_JSON, ok, readJson } from '@/lib/api';
import { getAddress, parseAddress, removeAddress, updateAddress } from '@/lib/profile';

export const dynamic = 'force-dynamic';
const NOT_FOUND = 'Адрес не найден';

/** GET /api/addresses/{id}: один адрес (Read). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const a = await authed();
  if ('res' in a) return a.res;
  if (!isUuid(params.id)) return err(NOT_FOUND, 404);
  const address = await getAddress(a.user.id, params.id);
  return address ? ok({ address }) : err(NOT_FOUND, 404);
}

/** PATCH /api/addresses/{id}: изменить адрес (Update). Можно прислать только изменяемые поля. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const a = await authed();
  if ('res' in a) return a.res;
  if (!isUuid(params.id)) return err(NOT_FOUND, 404);
  const body = await readJson(req);
  if (!body) return err(NEED_JSON);
  const current = await getAddress(a.user.id, params.id);
  if (!current) return err(NOT_FOUND, 404);
  const p = parseAddress(body, current);
  if (!p.ok) return err(p.error);
  const address = await updateAddress(a.user.id, params.id, p.row);
  return address ? ok({ address }) : err(NOT_FOUND, 404);
}

/** DELETE /api/addresses/{id}: удалить адрес (Delete). */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const a = await authed();
  if ('res' in a) return a.res;
  if (!isUuid(params.id)) return err(NOT_FOUND, 404);
  return (await removeAddress(a.user.id, params.id)) ? ok({ deleted: true }) : err(NOT_FOUND, 404);
}
