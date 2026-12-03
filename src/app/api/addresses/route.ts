import { authed, err, NEED_JSON, ok, readJson } from '@/lib/api';
import { createAddress, listAddresses, parseAddress } from '@/lib/profile';

export const dynamic = 'force-dynamic';

/** GET /api/addresses: список моих адресов (Read). */
export async function GET() {
  const a = await authed();
  if ('res' in a) return a.res;
  return ok({ addresses: await listAddresses(a.user.id) });
}

/** POST /api/addresses: добавить адрес (Create). Тело: { recipient, phone, city, address }. */
export async function POST(req: Request) {
  const a = await authed();
  if ('res' in a) return a.res;
  const body = await readJson(req);
  if (!body) return err(NEED_JSON);
  const p = parseAddress(body);
  if (!p.ok) return err(p.error);
  const r = await createAddress(a.user.id, p.row);
  if (!r.ok) return err(r.error, r.status ?? 400);
  return ok({ address: r.address }, 201);
}
