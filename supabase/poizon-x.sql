-- Apply after schema.sql. All existing orders retain a NULL px_request.
begin;
alter table orders add column if not exists px_request jsonb, add column if not exists px_quote jsonb;
alter table shipments add column if not exists px_quote jsonb;
alter table commission_rules add column if not exists minimum numeric(12,2) not null default 0 check(minimum>=0),
 add column if not exists unit text not null default 'order' check(unit in ('order','line','item'));
alter table delivery_tariffs add column if not exists client_rub boolean not null default false;
create unique index if not exists px_tariff_name on delivery_tariffs(lower(trim(name))) where client_rub and active;
alter table extra_services add column if not exists included text[] not null default '{}', add column if not exists cost numeric(12,2) check(cost>=0);
alter table transactions drop constraint if exists transactions_kind_check;
alter table transactions add constraint transactions_kind_check check(kind in ('topup','order','shipment','cashback','referral','refund','adjust','bonus','subscription')) not valid;

create table if not exists px_plans(
 code text primary key check(code in ('LITE','PLUS','BLACK')),price numeric(12,2) not null check(price>0),
 low numeric(12,2) not null check(low>=0),high numeric(12,2) check(high>=low),
 budget numeric(12,2) not null check(budget>=0),reserve numeric(12,2) not null check(reserve>=0),
 cap numeric(12,2) not null check(cap>=0), features text not null, version int not null default 1);
insert into px_plans(code,price,low,high,budget,reserve,cap,features) values
 ('LITE',299,10000,20000,140,80,0,'Фотоотчёт'),
 ('PLUS',999,10000,40000,700,80,0,'Фото и видео, проверка размера, цвета и артикула, защитная упаковка, приоритетный выкуп и поддержка'),
 ('BLACK',2499,0,null,1250,650,500,'Всё из PLUS, персональный менеджер и приоритетная обработка')
on conflict do nothing;
create table if not exists px_periods(
 id uuid primary key,user_id uuid not null references users,plan jsonb not null,remaining numeric(12,2) not null check(remaining>=0),
 used numeric(12,2) not null default 0 check(used>=0),starts_at timestamptz not null default now(),ends_at timestamptz not null);
create index if not exists px_current on px_periods(user_id,ends_at);
create table if not exists px_usage(
 ref uuid primary key,period uuid not null references px_periods,kind text not null,spent numeric(12,2) not null check(spent>=0),
 shipping numeric(12,2) not null check(shipping between 0 and spent),fees numeric(12,2) not null,expense numeric(12,2) not null,
 created_at timestamptz not null default now(),released_at timestamptz,retained numeric(12,2) not null default 0);
create table if not exists px_catalog(
 id uuid primary key default gen_random_uuid(),category text,brand text not null,model text not null,color text,sku text,grid text,size text,
 url text,photo text,currency text not null default 'CNY' check(currency in ('CNY','RUB')),price numeric(12,2) check(price>0),purchase numeric(12,2) check(purchase>=0),
 net numeric(10,3) check(net>0),packed numeric(10,3) check(packed>0),actual numeric(10,3) check(actual>0),dimensions text,
 tariffs text[],services text[],rule_id uuid references commission_rules on delete set null,model_rule uuid references commission_rules on delete set null,
 status text not null default 'draft' check(status in ('draft','active','archived')),updated_at timestamptz not null default now());
create table if not exists px_carriers(id uuid primary key default gen_random_uuid(),country text not null,source text not null,observed date,
 currency text, rate numeric check(rate>0),method text,days_min int,days_max int,minimum numeric,volume numeric,services text,
 from_price boolean,example numeric,price numeric check(price>=0));
create table if not exists px_costs(ref uuid primary key,carrier text,items jsonb not null,updated_at timestamptz default now());
create table if not exists px_audit(id bigint generated always as identity primary key,entity text,actor uuid,record jsonb,at timestamptz default now());
do $$
declare t text;
begin
 foreach t in array array['px_plans','px_periods','px_usage','px_catalog','px_carriers','px_costs','px_audit'] loop
 execute format('alter table %I enable row level security',t);
 execute format('revoke all on %I from public,anon,authenticated',t);
 execute format('grant select,insert,update on %I to service_role',t);
 end loop;
end$$;
insert into settings(key,value) values ('px_insurance','4.5'),('px_factor','1.30'),('px_margin','0'),('px_handling','0'),('px_purchase','0'),('px_cover','true') on conflict do nothing;
alter table parcels drop constraint if exists parcels_status_check;
alter table parcels add constraint parcels_status_check check(status in ('incoming','in_stock','in_shipment','shipped','cancelled')) not valid;


create or replace function px_subscribe(who uuid,request_id uuid,tariff text,revision int) returns uuid language plpgsql set search_path=public as $$
declare p px_plans;
begin
 perform 1 from users where id=who and deleted_at is null for update;
 if not found then raise exception 'USER'; end if;
 if exists(select from px_periods where id=request_id and user_id=who) then return request_id; end if;
 if exists(select from px_periods where user_id=who and ends_at>now()) then raise exception 'ACTIVE'; end if;
 select * into strict p from px_plans where code=tariff and version=revision for share;
 insert into px_periods(id,user_id,plan,remaining,ends_at) values(request_id,who,to_jsonb(p),p.budget,now()+interval '1 month');
 perform apply_tx(who,-p.price,'subscription','Подписка X '||tariff,request_id,who);
 return request_id;
end$$;

-- A quote is produced by trusted server code. Compare-and-swap against the exact
-- reviewed version, period and budget under row locks before posting a debit.
create or replace function px_pay(who uuid,ref_id uuid,shipping boolean,expected numeric,revision text) returns boolean language plpgsql set search_path=public as $$
declare q jsonb; total numeric; state text; n int; p px_periods; delta numeric; k numeric; kind text;
begin
 perform 1 from users where id=who and deleted_at is null for update;
 if not found then raise exception 'USER'; end if;
 if shipping then
 select px_quote,cost_rub,status,no into strict q,total,state,n from shipments where id=ref_id and user_id=who for update;
 kind:='shipment';
 else
 select px_quote,total_rub,status,no into strict q,total,state,n from orders where id=ref_id and user_id=who for update;
 kind:='order';
 end if;
 if state not in ('priced','requested','new','cancelled') then return false; end if;
 if state<>'priced' or total is null or total<=0 or total is distinct from expected or coalesce(q->>'version','') is distinct from revision then raise exception 'STALE'; end if;
 if q is not null then
 if not shipping and ((q->>'covered')::boolean is not true or not exists(select from settings where key='px_cover' and value='true'::jsonb)) then raise exception 'COVER'; end if;
 select * into p from px_periods where user_id=who and ends_at>now() order by ends_at desc limit 1 for update;
 if p.id is distinct from (q->>'period')::uuid then raise exception 'STALE'; end if;
 if p.id is not null then
 delta:=(q->>'spent')::numeric; k:=(q->>'k')::numeric;
 if p.remaining is distinct from (q->>'before')::numeric or p.used is distinct from (q->>'usedBefore')::numeric or delta>p.remaining or p.used+k>(p.plan->>'cap')::numeric then raise exception 'STALE'; end if;
 update px_periods set remaining=remaining-delta, used=used+k where id=p.id;
 insert into px_usage(ref,period,kind,spent,shipping,fees,expense) values(ref_id,p.id,kind,delta,k,(q->>'fees')::numeric,(q->>'x')::numeric);
 end if;
 end if;
 perform apply_tx(who,-total,kind,case when shipping then 'Оплата отправления #' else 'Оплата заказа #' end||n,ref_id,who);
 if shipping then update shipments set status='paid',updated_at=now() where id=ref_id;
 else update orders set status='paid',updated_at=now() where id=ref_id; end if;
 return true;
end$$;

create or replace function px_cancel(ref_id uuid,shipping boolean,staff uuid,incurred numeric) returns numeric language plpgsql set search_path=public as $$
declare who uuid; state text; r px_usage; retained_cost numeric; refund numeric;
begin
 if not exists(select from users where id=staff and role in ('admin','manager') and deleted_at is null) or incurred<0 or incurred is null then raise exception 'INVALID'; end if;
 if shipping then select user_id into strict who from shipments where id=ref_id;
 else select user_id into strict who from orders where id=ref_id; end if;
 perform 1 from users where id=who for update;
 if shipping then select status into strict state from shipments where id=ref_id for update;
 else select status into strict state from orders where id=ref_id for update; end if;
 if state='cancelled' then return 0; end if;
 if state in ('delivered','at_warehouse') then raise exception 'LOCKED'; end if;
 select * into r from px_usage where ref=ref_id and released_at is null for update;
 if found then
 retained_cost:=least(r.spent,round(incurred,2));
 update px_periods set remaining=remaining+r.spent-retained_cost,used=used-greatest(0,r.shipping-retained_cost) where id=r.period;
 update px_usage set released_at=now(),retained=retained_cost where ref=ref_id;
 end if;
 select greatest(0,-sum(t.amount)) into refund from transactions t where t.ref_id=px_cancel.ref_id and t.user_id=who and t.kind in ('order','shipment','refund');
 if refund>0 then perform apply_tx(who,refund,'refund','Возврат при отмене',ref_id,staff); end if;
 if shipping then
 update shipments set status='cancelled',updated_at=now() where id=ref_id;
 update parcels set status='in_stock',shipment_id=null where shipment_id=ref_id;
 update user_perks set status='available',shipment_id=null,used_at=null where shipment_id=ref_id;
 else
 update orders set status='cancelled',updated_at=now() where id=ref_id;
 update parcels set status='cancelled' where order_id=ref_id and status='incoming';
 end if;
 return refund;
end$$;

insert into px_catalog(id,brand,model,category) values
('8296ceda-b26b-524d-976c-e8278708929d','Nike','Air Force 1 ''07','Кроссовки'),
('c33a0667-bae4-5cd1-b2a0-18e0a479fcdf','Nike','Dunk Low','Кроссовки'),
('eb1d4a3e-7d37-5f6d-bec4-e9c244cbe226','Nike','Air Max 90','Кроссовки'),
('9926ec94-14f3-54b6-86fc-db857b454f1c','Nike','Air Max 97','Кроссовки'),
('066e2dac-58ad-57be-9859-a0fbf2c14312','Nike','Zoom Vomero 5','Кроссовки'),
('73bdd1dd-76d3-53d1-9182-13c27269e21d','Jordan','Air Jordan 1 Low','Кроссовки'),
('2fd87330-6e8d-5a0e-87af-ab4635997112','Jordan','Air Jordan 1 Mid','Кроссовки'),
('a2da3820-e746-5510-99d6-8feec4cb5a65','Jordan','Air Jordan 1 Retro High OG','Кроссовки'),
('6e2fd8a0-9d3a-59c0-8e7c-cebd53a652f2','Jordan','Air Jordan 4 Retro','Кроссовки'),
('7489565a-c31f-5d45-b529-ae3b4a9d2a72','adidas','Samba OG','Кроссовки'),
('1cf9b52c-88ce-5075-9b8e-6b2323c56c9f','adidas','Gazelle Indoor','Кроссовки'),
('328d6b4b-55e2-53c9-89d9-dfafda606274','adidas','Campus 00s','Кроссовки'),
('5b641fd9-9a42-510a-8e26-15233bab6ae9','adidas','Handball Spezial','Кроссовки'),
('3f7e7bb2-38ff-5d6f-b960-8777a05f78f3','New Balance','530','Кроссовки'),
('2010d446-9ae3-5ca7-9b8b-c8ee106b4b45','New Balance','2002R','Кроссовки'),
('b05a8b66-bbc0-5678-975d-956a27a34076','New Balance','1906R','Кроссовки'),
('6bbd633f-0630-5af2-9360-a3da3cd4ad03','New Balance','9060','Кроссовки'),
('a9a715c3-438f-5415-ba7a-50f08b846cd2','New Balance','990v6','Кроссовки'),
('55a7f045-4fab-523f-a42d-2bbeffb5316e','ASICS','GEL-KAYANO 14','Кроссовки'),
('20be783a-c6bc-5947-94d2-7997c6af3aa9','ASICS','GEL-1130','Кроссовки'),
('92c4410e-1ff8-50db-9094-514f46e05ad5','ASICS','GEL-NYC','Кроссовки'),
('3a503507-a9a7-5071-b677-c6281384f2bd','PUMA','Palermo','Кроссовки'),
('c6112167-f952-5fb5-a6c3-150ade0b0550','PUMA','Speedcat OG','Кроссовки'),
('f5337cb6-5e86-5d6f-9112-5e35d9f6043e','PUMA','Suede Classic','Кроссовки'),
('2c0a6989-56b1-5a6b-a87c-fc7a69d5b803','Salomon','XT-6','Кроссовки'),
('2472607c-5a64-5dd7-8465-9227813b9ec4','Salomon','ACS Pro','Кроссовки'),
('59c3cace-9144-5857-8643-001ea7b468d5','Converse','Chuck Taylor All Star','Кроссовки'),
('2daae159-0356-5970-8c26-70a5c0b0d3fd','Converse','Chuck 70','Кроссовки') on conflict do nothing;

insert into commission_rules(id,name,category,fee_type,value,minimum,active) values
('670f2920-f59b-5f72-86c1-acadc06c0504','Кроссовки','Кроссовки','percent',10,990,False),
('cdb0ed33-cd21-56ac-bfbb-5e7272085c53','Ботинки, сапоги','Ботинки, сапоги','percent',12,1190,False),
('6948e933-b723-5646-a11f-a4c5afa78e43','Сланцы, тапочки','Сланцы, тапочки','fixed',590,590,False),
('7001da6b-4f4d-5b02-a3a3-7f2495c47e20','Футболки, майки','Футболки, майки','fixed',490,490,False),
('b86ce23a-7eda-5297-b3fd-aee63a3a8cff','Рубашки, поло','Рубашки, поло','percent',10,590,False),
('7dc19ddf-927f-5f9c-8f7a-2a30a8fcf751','Худи, свитшоты','Худи, свитшоты','percent',10,790,False),
('1fc6007a-d934-5910-9e76-59c0f9eec3c1','Джинсы, брюки','Джинсы, брюки','percent',10,790,False),
('ddc5d566-7830-5281-9f71-22c75587ef4a','Шорты','Шорты','fixed',490,490,False),
('8be1cf04-306e-5153-b233-39ecea455f92','Куртки, ветровки','Куртки, ветровки','percent',12,990,False),
('bdd39556-300c-598c-9687-5035e36e0c18','Пуховики','Пуховики','percent',12,1490,False),
('fcabbb6c-795b-59ec-bc86-be3b4fdaeb11','Кепки, шапки','Кепки, шапки','fixed',390,390,False),
('a96d9986-1c90-5582-8f17-39859c0d39e0','Носки','Носки','fixed',290,290,False),
('512a50a1-09a1-5422-9195-acba9a43894b','Нижнее бельё','Нижнее бельё','fixed',390,390,False),
('ffc8fc64-856e-526e-bb6c-3913114c0658','Рюкзаки','Рюкзаки','percent',10,890,False),
('41afadba-ff4e-53e8-bb17-c097d62e09ac','Сумки','Сумки','percent',12,990,False),
('a01addb8-b8ca-51dc-a3c4-3f162f853599','Кошельки, ремни','Кошельки, ремни','percent',10,590,False),
('2b3b6e0e-2e86-55b6-89c6-0bcae557f229','Очки','Очки','percent',12,690,False),
('cdb0f2f0-0caa-5038-bbc5-005f06313076','Часы','Часы','percent',12,1490,False),
('d3557927-02fd-566b-be07-30af933fedb2','Украшения','Украшения','percent',15,790,False),
('824323aa-6e46-5710-ba30-b95737149a8f','Электроника','Электроника','percent',12,1490,False),
('701fc5d8-ea48-53ce-bf7c-60a190a73d3c','Игрушки, коллекционные товары','Игрушки, коллекционные товары','percent',12,590,False),
('d5772cd3-b9a8-5c84-ab51-ccc69427d08f','Спортивный инвентарь','Спортивный инвентарь','percent',12,790,False),
('52392130-4544-535b-ae21-d1e1936b9874','Люксовые товары','Люксовые товары','percent',15,2990,False),
('d3dda3fe-47f7-50be-920f-d3b352324c20','Прочие товары','Прочие товары','percent',12,690,False) on conflict do nothing;

insert into extra_services(id,name,value,active,included) values
('03809123-4873-5ab6-aa04-0df3ede0181c','Сервисный сбор бота',99,False,'{}'),
('8a883fbe-b0a4-548a-a770-447b0fef6974','Стандартная проверка товара',0,False,'{}'),
('70f0499f-231e-5e25-a2e8-37c3ebdb3550','Дополнительный фотоотчёт',199,False,'{LITE,PLUS,BLACK}'),
('6ad210a5-f464-5f36-8506-77d5a474185d','Видеообзор товара',349,False,'{PLUS,BLACK}'),
('019af394-e1f1-5b0c-b1de-bcc2789f0571','Дополнительные замеры',199,False,'{}'),
('6236cb13-c353-58b9-bd8e-2f5989be7950','Удаление коробки',0,False,'{}'),
('31f79fe0-17d6-5c72-95c9-11e1dce0f081','Усиленная упаковка',299,False,'{PLUS,BLACK}'),
('beba019f-72a7-51d7-8fca-319523b6c253','Защита обувной коробки',249,False,'{}'),
('a86438f6-3b9f-5bb9-acf9-92f74a9d08cc','Вакуумная упаковка',249,False,'{}'),
('3b3445fb-4e7d-57d3-8d68-7360a2c5038c','Приоритетная обработка',399,False,'{BLACK}'),
('8a27ee81-0c12-5c4d-80b2-3d755c2fe83b','Поиск товара менеджером',299,False,'{}'),
('b8c62a70-8ae2-5464-b01b-7b8b7c534b7c','Оформление возврата в Китае',490,False,'{}') on conflict do nothing;

insert into delivery_tariffs(id,name,per_kg,days,client_rub,sort) values
('b1887757-87a9-5401-8deb-f37eab24b583','Обычная авто',650,'20–25 дней',True,1),
('6c66b112-a792-5d07-8ef1-f003aff0c1e8','Быстрая авто',1600,'10 дней',True,2),
('42bae4cc-1d2f-5bec-b110-e48268022c26','Экспресс авиа',3000,'1–3 дня',True,3) on conflict do nothing;

insert into px_carriers(id,country,source) values
('e1f128a1-d6cd-5cf3-93ee-2c4ef623f48c','Китай','https://taopost.ru'),
('bd7299cb-9f0b-5c53-bdac-6ef25f3592f0','Китай','https://kitlin.ru'),
('2fdfab02-d8ba-5ffc-ad6e-c92e99db7226','Япония','https://sedori.ru'),
('250a6e09-ad6d-5080-a3a5-ef804102a19e','Япония','https://theget.ru'),
('80b601ee-2521-55de-b2d3-4e1c50609bb7','Германия','https://forwardcdek.ru'),
('ad5c1c05-df52-5c74-af85-9a78ef8d0502','Германия','https://bpd.direct') on conflict do nothing;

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
  returning id,no,user_id,coalesce((px_quote->>'goods')::numeric,total_rub) as total_rub into o;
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
    px_quote = nullif(p_fields->'quote','null'::jsonb),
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


create or replace function px_log() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_table_name='px_plans' and tg_op='UPDATE' then new.version:=old.version+1; end if;
 insert into px_audit(entity,actor,record) values(tg_table_name,(to_jsonb(new)->>'px_author')::uuid,to_jsonb(new));
 return new;
end$$;
do $$
declare t text;
begin
 foreach t in array array['settings','commission_rules','delivery_tariffs','extra_services','surcharge_rules','px_catalog','px_carriers','px_plans','px_costs'] loop
 execute format('alter table %I add column if not exists px_author uuid',t);
 execute format('drop trigger if exists px_version on %I',t);
 execute format('create trigger px_version before insert or update on %I for each row execute function px_log()',t);
 end loop;
end$$;
revoke execute on function px_subscribe(uuid,uuid,text,int),px_pay(uuid,uuid,boolean,numeric,text),px_cancel(uuid,boolean,uuid,numeric),px_log() from public,anon,authenticated;
grant execute on function px_subscribe(uuid,uuid,text,int),px_pay(uuid,uuid,boolean,numeric,text),px_cancel(uuid,boolean,uuid,numeric) to service_role;
commit;
