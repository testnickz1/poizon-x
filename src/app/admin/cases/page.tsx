import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { CASES_MODE_LABEL, PRIZE_KINDS, getCasesMode, getRequireTelegram, loadCases, type CaseInfo, type CasePrize, type CasesMode } from '@/lib/cases';
import { deletePrize, grantCaseAction, saveCase, saveCasesSettings, savePrize } from '../actions';
import Submit from '@/components/Submit';
import { Flash, Title } from '@/components/ui';

export const dynamic = 'force-dynamic';

const pct = (n: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);

const GRANT_ON = [
  { key: 'register', label: 'При регистрации' },
  { key: 'first_order', label: 'За первый заказ (пока вручную)' },
  { key: 'orders_count', label: 'За число заказов (пока вручную)' },
  { key: 'referral', label: 'За приглашение друзей (пока вручную)' },
  { key: 'event', label: 'Сезонный или праздничный (вручную)' },
  { key: 'manual', label: 'Только вручную' },
];

function PrizeForm({ caseId, p, drops }: { caseId: string; p?: CasePrize; drops?: number }) {
  return (
    <form action={savePrize} className="card stack">
      <input type="hidden" name="case_id" value={caseId} />
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="inline-form">
        <label className="field"><span>Название приза</span><input type="text" name="name" defaultValue={p?.name ?? ''} required maxLength={100} placeholder="Например: 300 ₽ на баланс" /></label>
        <label className="field">
          <span>Вид приза</span>
          <select name="kind" defaultValue={p?.kind ?? 'money'}>
            {PRIZE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Сумма, ₽ (для денег)</span><input type="number" step="1" min="0" name="amount" defaultValue={p && p.kind === 'money' ? p.amount : ''} /></label>
        <label className="field"><span>Вес (шанс = вес / сумма весов)</span><input type="number" step="0.001" min="0" name="weight" defaultValue={p?.weight ?? 0} required /></label>
      </div>
      <div className="inline-form">
        <label className="field"><span>Для доставки: виды через запятую (пусто — любые)</span><input type="text" name="methods" defaultValue={(p?.params?.methods ?? []).join(', ')} placeholder="авто, авиа" /></label>
        <label className="field"><span>Для доставки: лимит веса, кг (0 — без лимита)</span><input type="number" step="0.1" min="0" name="max_kg" defaultValue={p?.params?.max_kg ?? 0} /></label>
      </div>
      <div className="row between wrap">
        <label className="check"><input type="checkbox" name="active" defaultChecked={p ? p.active : true} /><span>Участвует в выпадении</span></label>
        <label className="field" style={{ maxWidth: 110 }}><span>Порядок</span><input type="number" step="1" name="sort" defaultValue={p?.sort ?? 0} /></label>
        <div className="row">
          {p && <span className="small muted">Шанс {pct(p.chance)}% · выпало {drops ?? 0}</span>}
          <Submit className="btn primary">{p ? 'Сохранить' : 'Добавить приз'}</Submit>
          {p && <Submit className="btn danger" formAction={deletePrize} confirm="Удалить приз? История открытий сохранится." pendingText="…">Удалить</Submit>}
        </div>
      </div>
    </form>
  );
}

function CaseBlock({ c, drops }: { c: CaseInfo; drops: Record<string, number> }) {
  const totalWeight = c.prizes.filter((p) => p.active).reduce((a, p) => a + p.weight, 0);
  return (
    <div className="stack">
      <form action={saveCase} className="card stack">
        <input type="hidden" name="id" value={c.id} />
        <h2>{c.name} <span className="small muted">· код {c.code}</span></h2>
        <div className="inline-form">
          <label className="field"><span>Название</span><input type="text" name="name" defaultValue={c.name} required maxLength={100} /></label>
          <label className="field"><span>Описание</span><input type="text" name="description" defaultValue={c.description ?? ''} maxLength={500} /></label>
          <label className="field"><span>Срок призов-льгот, дней</span><input type="number" step="1" min="1" max="3650" name="perk_days" defaultValue={c.perk_days} required /></label>
        </div>
        <div className="row between wrap">
          <label className="check"><input type="checkbox" name="active" defaultChecked={c.active} /><span>Кейс включён</span></label>
          <label className="check"><input type="checkbox" name="one_per_telegram" defaultChecked={c.one_per_telegram} /><span>Один кейс на один Telegram (защита от мультиаккаунтов)</span></label>
          <label className="field" style={{ maxWidth: 110 }}><span>Порядок</span><input type="number" step="1" name="sort" defaultValue={c.sort} /></label>
          <Submit className="btn primary">Сохранить кейс</Submit>
        </div>
        <p className="xs muted">Условие выдачи: {GRANT_ON.find((g) => g.key === c.grant_on)?.label ?? c.grant_on}. Сумма весов активных призов: {pct(totalWeight)}.</p>
      </form>

      <form action={grantCaseAction} className="card stack">
        <input type="hidden" name="code" value={c.code} />
        <h3>Выдать кейс вручную</h3>
        <div className="inline-form">
          <label className="field"><span>Номер клиента (пусто — выдать себе для проверки)</span><input type="text" name="client" placeholder="PX-100001" /></label>
        </div>
        <Submit>Выдать кейс</Submit>
        <p className="xs muted">Каждая выдача — отдельный кейс. Клиенту придёт уведомление в Telegram.</p>
      </form>

      <h3>Призы и вероятности</h3>
      {c.prizes.length === 0 && <div className="card small muted">Призов нет. Добавьте ниже: без активных призов кейс не откроется.</div>}
      {c.prizes.map((p) => <PrizeForm key={p.id} caseId={c.id} p={p} drops={drops[p.id]} />)}
      <h3>Новый приз</h3>
      <PrizeForm caseId={c.id} />
    </div>
  );
}

export default async function AdminCases({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const [mode, requireTg, cases, { data: openings }] = await Promise.all([
    getCasesMode(),
    getRequireTelegram(),
    loadCases({ all: true }),
    db().from('case_openings').select('prize_id'),
  ]);
  const drops: Record<string, number> = {};
  for (const o of openings ?? []) if (o.prize_id) drops[o.prize_id] = (drops[o.prize_id] ?? 0) + 1;

  return (
    <div className="stack">
      <Title>Кейсы</Title>
      <Flash error={searchParams.error} success={searchParams.ok} />

      {cases.length === 0 && (
        <div className="alert error">
          Таблицы кейсов не найдены в базе. Выполните обновлённый <b>supabase/schema.sql</b> в Supabase SQL Editor, затем обновите страницу.
        </div>
      )}

      <form action={saveCasesSettings} className="card stack">
        <h3>Выдача кейсов</h3>
        <label className="field">
          <span>Режим</span>
          <select name="mode" defaultValue={mode}>
            {(Object.keys(CASES_MODE_LABEL) as CasesMode[]).map((m) => <option key={m} value={m}>{CASES_MODE_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" name="require_telegram" defaultChecked={requireTg} /><span>Открывать кейс можно только с привязанным Telegram (админам не нужно)</span></label>
        <Submit>Сохранить</Submit>
        <p className="xs muted">
          «Только админам»: новым пользователям кейсы не выдаются, админы получили свой тестовый кейс и могут выдавать себе ещё. «Всем»: каждый новый пользователь получает Welcome Case при регистрации. «Выключено»: открыть кейс нельзя никому.
        </p>
      </form>

      {cases.map((c) => <CaseBlock key={c.id} c={c} drops={drops} />)}

      <h2 style={{ marginTop: 10 }}>Новый кейс</h2>
      <form action={saveCase} className="card stack">
        <div className="inline-form">
          <label className="field"><span>Код (латиница, например silver)</span><input type="text" name="code" required pattern="[a-zA-Z0-9_\-]{2,30}" /></label>
          <label className="field"><span>Название</span><input type="text" name="name" required maxLength={100} placeholder="Silver Case" /></label>
          <label className="field">
            <span>Когда выдаётся</span>
            <select name="grant_on" defaultValue="manual">
              {GRANT_ON.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Срок призов-льгот, дней</span><input type="number" step="1" min="1" max="3650" name="perk_days" defaultValue={30} required /></label>
        </div>
        <label className="field"><span>Описание</span><input type="text" name="description" maxLength={500} /></label>
        <div className="row between wrap">
          <label className="check"><input type="checkbox" name="active" defaultChecked /><span>Включён</span></label>
          <label className="check"><input type="checkbox" name="one_per_telegram" /><span>Один кейс на один Telegram</span></label>
          <Submit className="btn primary">Создать кейс</Submit>
        </div>
        <p className="xs muted">Новый кейс создаётся без призов: добавьте их после создания. Автоматическая выдача пока работает только для Welcome Case при регистрации, остальные кейсы выдаются вручную.</p>
      </form>
    </div>
  );
}
