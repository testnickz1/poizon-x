// Кейсы с призами: загрузка данных для клиента и админки. Все чтения устойчивы к отсутствию таблиц
// (пока схема в базе не обновлена, приложение работает как раньше, просто без кейсов).
import { db } from './db';
import type { PerkKind, PerkRow } from './perks';

export type CasesMode = 'off' | 'admins' | 'all';

export const CASES_MODE_LABEL: Record<CasesMode, string> = {
  off: 'Выключено: кейсы никому не выдаются',
  admins: 'Только админам (проверка дизайна): новым пользователям не выдаётся',
  all: 'Всем новым пользователям при регистрации',
};

export const PRIZE_KINDS: { key: 'money' | PerkKind; label: string }[] = [
  { key: 'money', label: 'Деньги на баланс' },
  { key: 'free_processing', label: 'Бесплатная обработка (комиссия)' },
  { key: 'free_delivery', label: 'Бесплатная доставка' },
  { key: 'free_insurance', label: 'Бесплатная страховка' },
  { key: 'gift', label: 'Подарок к посылке' },
];

const settingValue = async (key: string): Promise<unknown> => {
  const { data } = await db().from('settings').select('value').eq('key', key).maybeSingle();
  return data?.value;
};

export async function getCasesMode(): Promise<CasesMode> {
  try {
    const v = await settingValue('cases_mode');
    return v === 'all' || v === 'off' || v === 'admins' ? v : 'admins';
  } catch {
    return 'off';
  }
}

export async function getRequireTelegram(): Promise<boolean> {
  try {
    const v = await settingValue('cases_require_telegram');
    return v === false ? false : true;
  } catch {
    return true;
  }
}

export type CasePrize = {
  id: string;
  name: string;
  kind: 'money' | PerkKind;
  amount: number;
  params: { methods?: string[]; max_kg?: number };
  weight: number;
  active: boolean;
  sort: number;
  chance: number; // %, считается от суммы весов активных призов
};

export type CaseInfo = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  grant_on: string;
  perk_days: number;
  one_per_telegram: boolean;
  active: boolean;
  sort: number;
  prizes: CasePrize[];
};

/** Кейсы с призами и вероятностями. Для клиента только активные призы, для админки все. */
export async function loadCases(opts: { ids?: string[]; all?: boolean } = {}): Promise<CaseInfo[]> {
  try {
    let q = db().from('reward_cases').select('*').order('sort').order('created_at');
    if (opts.ids) q = q.in('id', opts.ids.length ? opts.ids : ['00000000-0000-0000-0000-000000000000']);
    const { data: cases, error } = await q;
    if (error || !cases) return [];
    const { data: prizes } = await db().from('reward_prizes').select('*').in('case_id', cases.map((c) => c.id)).order('sort').order('created_at');
    return cases.map((c) => {
      const list = (prizes ?? []).filter((p) => p.case_id === c.id && (opts.all || p.active));
      const total = list.filter((p) => p.active && Number(p.weight) > 0).reduce((a, p) => a + Number(p.weight), 0);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description ?? null,
        grant_on: c.grant_on,
        perk_days: Number(c.perk_days),
        one_per_telegram: !!c.one_per_telegram,
        active: !!c.active,
        sort: Number(c.sort),
        prizes: list.map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          amount: Number(p.amount),
          params: p.params ?? {},
          weight: Number(p.weight),
          active: !!p.active,
          sort: Number(p.sort),
          chance: p.active && total > 0 ? Math.round((Number(p.weight) / total) * 10000) / 100 : 0,
        })),
      };
    });
  } catch {
    return [];
  }
}

export type OpeningRow = {
  id: string;
  case_name: string;
  prize_name: string;
  prize_kind: string;
  prize_amount: number;
  chance_pct: number;
  created_at: string;
};

export type ClientPerk = PerkRow & { status: string };

export type CasesView = {
  grants: { id: string; case: CaseInfo; manual: boolean }[]; // неоткрытые кейсы (manual — выдан админом: открывается без условий)
  cases: CaseInfo[]; // кейсы, о которых показываем призы и вероятности
  openings: OpeningRow[];
  perks: ClientPerk[]; // действующие призы-льготы
};

export async function loadCasesView(userId: string): Promise<CasesView> {
  const empty: CasesView = { grants: [], cases: [], openings: [], perks: [] };
  try {
    const [{ data: grants, error }, { data: openings }, { data: perks }] = await Promise.all([
      db().from('case_grants').select('id,case_id,status,source_key,created_at').eq('user_id', userId).order('created_at'),
      db().from('case_openings').select('id,case_id,prize_name,prize_kind,prize_amount,chance_pct,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
      db().from('user_perks').select('id,kind,name,params,expires_at,status').eq('user_id', userId).eq('status', 'available').gt('expires_at', new Date().toISOString()).order('expires_at'),
    ]);
    if (error) return empty;
    const caseIds = Array.from(new Set([...(grants ?? []).map((g) => g.case_id), ...(openings ?? []).map((o) => o.case_id)]));
    const cases = caseIds.length ? await loadCases({ ids: caseIds }) : [];
    const byId = new Map(cases.map((c) => [c.id, c]));
    return {
      grants: (grants ?? [])
        .filter((g) => g.status === 'granted' && byId.has(g.case_id))
        .map((g) => ({ id: g.id as string, case: byId.get(g.case_id) as CaseInfo, manual: String(g.source_key ?? '').startsWith('manual:') })),
      cases,
      openings: (openings ?? []).map((o) => ({
        id: o.id,
        case_name: byId.get(o.case_id)?.name ?? 'Кейс',
        prize_name: o.prize_name,
        prize_kind: o.prize_kind,
        prize_amount: Number(o.prize_amount),
        chance_pct: Number(o.chance_pct),
        created_at: o.created_at,
      })),
      perks: (perks ?? []) as ClientPerk[],
    };
  } catch {
    return empty;
  }
}

/** Сколько у клиента неоткрытых кейсов (для плашки на главной). */
export async function countOpenGrants(userId: string): Promise<number> {
  try {
    const { count, error } = await db().from('case_grants').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'granted');
    return error ? 0 : count ?? 0;
  } catch {
    return 0;
  }
}

/** Есть ли у клиента что-то по кейсам (для пункта меню «Мои кейсы»). */
export async function hasCaseActivity(userId: string): Promise<boolean> {
  try {
    const { count, error } = await db().from('case_grants').select('id', { count: 'exact', head: true }).eq('user_id', userId);
    return !error && (count ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Призы клиента, которые можно применить к этому отправлению: свободные и уже закреплённые за ним. */
export async function loadUsablePerks(userId: string, shipmentId: string): Promise<PerkRow[]> {
  try {
    const nowIso = new Date().toISOString();
    const [{ data: free }, { data: mine }] = await Promise.all([
      db().from('user_perks').select('id,kind,name,params,expires_at').eq('user_id', userId).eq('status', 'available').gt('expires_at', nowIso),
      db().from('user_perks').select('id,kind,name,params,expires_at').eq('user_id', userId).eq('status', 'used').eq('shipment_id', shipmentId),
    ]);
    return [...(free ?? []), ...(mine ?? [])] as PerkRow[];
  } catch {
    return [];
  }
}

/** Возвращает клиенту призы, закреплённые за отправлением (при отмене отправления). */
export async function releasePerks(shipmentId: string): Promise<void> {
  try {
    await db().from('user_perks').update({ status: 'available', shipment_id: null, used_at: null }).eq('shipment_id', shipmentId).eq('status', 'used');
  } catch (e) {
    console.error('releasePerks failed', e);
  }
}

/** Выдать кейс; повторный вызов с тем же источником ничего не делает. Возвращает id выдачи или null. */
export async function grantCase(userId: string, code: string, source: string, by: string | null): Promise<string | null> {
  const { data, error } = await db().rpc('grant_case', { p_user: userId, p_code: code, p_source: source, p_by: by });
  if (error) {
    console.error('grant_case failed', error);
    return null;
  }
  return (data as string | null) ?? null;
}

/** При регистрации: Welcome Case выдаётся новому пользователю, только если режим «всем». Пока идёт проверка дизайна — никому. */
export async function grantWelcomeOnRegister(userId: string): Promise<string | null> {
  try {
    if ((await getCasesMode()) !== 'all') return null;
    return await grantCase(userId, 'welcome', 'welcome', null);
  } catch (e) {
    console.error('grantWelcomeOnRegister failed', e);
    return null;
  }
}
