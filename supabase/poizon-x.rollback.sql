-- Operational rollback before opening checkout. Never drop financial history.
-- Stop all writes and restore the old application together with this change.
begin;
lock table orders,shipments,px_periods in share row exclusive mode;
do $$
begin
 if exists(select from px_periods) or exists(select from orders where px_request is not null or px_quote is not null)
 or exists(select from shipments where px_quote is not null) then
 raise exception 'PX_ACTIVITY: reconcile subscriptions and orders before rollback';
 end if;
end$$;
update delivery_tariffs set active=false where id in ('b1887757-87a9-5401-8deb-f37eab24b583','6c66b112-a792-5d07-8ef1-f003aff0c1e8','42bae4cc-1d2f-5bec-b110-e48268022c26');
revoke execute on function px_subscribe(uuid,uuid,text,int),px_pay(uuid,uuid,boolean,numeric,text),px_cancel(uuid,boolean,uuid,numeric) from service_role;
create or replace function award_order(p_order uuid, p_by uuid)
returns jsonb
language plpgsql
as $$
declare
  paid numeric;
  o record;
  u record;
  cb_pct numeric := 0;
  tier_before text;
  tier_after text;
  spent_new numeric;
  cashback numeric := 0;
  ref_bonus numeric := 0;
  ref_pct numeric := 0;
  ref_months numeric := 0;
  friend_bonus numeric := 0;
  referrer_amount numeric := 0;
  goods numeric;
begin
  select coalesce(-sum(t.amount), 0) into paid
    from transactions t where t.ref_id = p_order and t.kind in ('order', 'refund');

  update orders set cashback_paid = true
   where id = p_order and cashback_paid = false and status = 'at_warehouse' and total_rub > 0 and paid > 0
  returning id, no, user_id, total_rub into o;
  if not found then
    return jsonb_build_object('skipped', true);
  end if;

  goods := round(o.total_rub, 2);
  select * into u from users where id = o.user_id for update;

  -- Уровень на момент прихода заказа; если подходящего нет — 0%
  select name, loyalty_tiers.pct into tier_before, cb_pct
    from loyalty_tiers where active and from_rub <= u.spent_rub order by from_rub desc limit 1;
  cb_pct := coalesce(cb_pct, 0);

  cashback := round(goods * cb_pct / 100, 2);
  if cashback > 0 then
    perform apply_tx(u.id, cashback, 'cashback', format('Кешбэк %s%% за заказ #%s', cb_pct, o.no), o.id, p_by);
  end if;

  update users set spent_rub = spent_rub + goods where id = u.id returning spent_rub into spent_new;
  select name into tier_after from loyalty_tiers where active and from_rub <= spent_new order by from_rub desc limit 1;

  if u.referred_by is not null then
    select coalesce((value #>> '{}')::numeric, 0) into ref_bonus from settings where key = 'referral_bonus';
    select coalesce((value #>> '{}')::numeric, 0) into ref_pct from settings where key = 'referral_percent';
    select coalesce((value #>> '{}')::numeric, 0) into ref_months from settings where key = 'referral_months';
    ref_bonus := coalesce(ref_bonus, 0);
    ref_pct := coalesce(ref_pct, 0);
    ref_months := coalesce(ref_months, 0);

    -- Приветственный бонус другу: один раз
    if not u.referral_bonus_paid and ref_bonus > 0 then
      update users set referral_bonus_paid = true where id = u.id and referral_bonus_paid = false;
      if found then
        perform apply_tx(u.id, ref_bonus, 'referral', 'Приветственный бонус по приглашению', o.id, p_by);
        friend_bonus := ref_bonus;
      end if;
    end if;

    -- Процент пригласившему с каждого заказа друга, пока не истёк срок (0 месяцев — без ограничения)
    referrer_amount := round(goods * ref_pct / 100, 2);
    if ref_pct > 0 and referrer_amount > 0
       and (ref_months = 0 or now() - u.created_at <= ref_months * interval '30.44 days') then
      perform apply_tx(u.referred_by, referrer_amount, 'referral',
                       format('Процент %s%% с заказа #%s вашего друга', ref_pct, o.no), o.id, p_by);
    else
      referrer_amount := 0;
    end if;
  end if;

  return jsonb_build_object(
    'skipped', false, 'no', o.no, 'user_id', o.user_id, 'referred_by', u.referred_by, 'goods', goods,
    'pct', cb_pct, 'cashback', cashback, 'tier_before', tier_before, 'tier_after', tier_after,
    'friend_bonus', friend_bonus, 'referrer_amount', referrer_amount
  );
end;
$$;

-- Сохранение расчёта отправления: итог и строки чека в одной транзакции (нет рассинхрона цены и чека)
create or replace function save_shipment_calc(p_id uuid, p_fields jsonb, p_lines jsonb, p_staff uuid)
returns jsonb
language plpgsql
as $$
declare
  s record;
  perk_ids jsonb := coalesce(p_fields->'perks', '[]'::jsonb);
  n int;
begin
  update shipments set
    weight_kg = (p_fields->>'weight')::numeric,
    delivery_rub = (p_fields->>'delivery')::numeric,
    insurance_rub = (p_fields->>'insurance')::numeric,
    commission_rub = (p_fields->>'commission')::numeric,
    extras_rub = (p_fields->>'extras')::numeric,
    category = nullif(p_fields->>'category', ''),
    commission_rule_id = nullif(p_fields->>'rule_id', '')::uuid,
    cost_rub = (p_fields->>'cost')::numeric,
    status = 'priced',
    priced_by = p_staff,
    priced_at = now(),
    updated_at = now()
  where id = p_id and status in ('requested', 'priced')
  returning id, no, user_id into s;
  if not found then
    return null;
  end if;

  delete from shipment_lines where shipment_id = p_id;
  insert into shipment_lines (shipment_id, kind, ref_id, name, amount, note, created_by)
  select p_id, x.kind, x.ref_id, x.name, x.amount, x.note, p_staff
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(kind text, ref_id uuid, name text, amount numeric, note text);

  -- Призы из кейсов: прежние призы этого отправления освобождаем, применённые сейчас закрепляем (в той же транзакции).
  -- Если приз успели израсходовать или он сгорел — расчёт откатывается целиком и его можно безопасно повторить.
  if to_regclass('user_perks') is not null then
    update user_perks set status = 'available', shipment_id = null, used_at = null
     where shipment_id = p_id and status = 'used'
       and id not in (select (jsonb_array_elements_text(perk_ids))::uuid);
    if jsonb_array_length(perk_ids) > 0 then
      update user_perks set status = 'used', shipment_id = p_id, used_at = coalesce(used_at, now())
       where id in (select (jsonb_array_elements_text(perk_ids))::uuid)
         and user_id = s.user_id
         and ((status = 'available' and expires_at > now()) or (status = 'used' and shipment_id = p_id));
      get diagnostics n = row_count;
      if n <> jsonb_array_length(perk_ids) then
        raise exception 'PERK_UNAVAILABLE';
      end if;
    end if;
  end if;

  return jsonb_build_object('id', s.id, 'no', s.no, 'user_id', s.user_id);
end;
$$;


commit;
