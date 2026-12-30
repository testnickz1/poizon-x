import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const run = (sql) => db.exec(sql);
const val = async (sql) => (await db.query(sql)).rows[0].v;
try {
  await run(
    'create role anon;create role authenticated;create role service_role bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean);',
  );
  const migration = fs.readFileSync('supabase/schema.sql', 'utf8').replace('create extension if not exists pgcrypto;', '');
  await run(migration);
  await run(
    "with u as (insert into users(name) values ('legacy') returning id) insert into orders(user_id,url,total_rub) select id,'https://example.org',120 from u",
  );
  await run(migration);
  const rollback=fs.readFileSync('docs/rollback.sql','utf8');
  await run(rollback);
  assert.equal(await val("select count(*)::int v from delivery_tariffs where client_rub and active"),0);
  await run("update delivery_tariffs set active=true where client_rub");
  await run(migration);
  await run(migration);
  assert.equal(await val("select total_rub::int v from orders where url='https://example.org'"), 120);
  assert.equal(
    await val("select has_function_privilege('authenticated','px_pay(uuid,uuid,boolean,numeric,text)','execute') v"),
    false,
  );
  assert.equal(await val("select has_table_privilege('anon','px_costs','select') v"), false);
  await run("update px_plans set features='updated' where code='BLACK';update settings set value='4.5' where key='px_insurance'");
  assert.equal(await val("select version v from px_plans where code='BLACK'"), 2);
  const user = crypto.randomUUID(),
    admin = crypto.randomUUID(),
    period = crypto.randomUUID();
  await run(`insert into users(id,role,balance) values('${user}','client',100000),('${admin}','admin',0)`);
  assert.equal(await val("select low::int v from px_plans where code='PLUS'"),5000);
  const liteLow = () => val("select low::int v from px_plans where code='LITE'");
  assert.equal(await liteLow(), 3000);
  await run("update px_plans set low=10000 where code='LITE'");
  await run(migration);
  assert.equal(await liteLow(), 10000); // Сохраняем изменённый вручную порог.
  await run("update px_plans set low=3000 where code='LITE'");
  assert.equal(await liteLow(), 3000);
  const buy = `select px_subscribe('${user}','${period}','PLUS',1)`;
  await run(buy);
  await run(buy);
  assert.equal(await val(`select balance::int v from users where id='${user}'`), 99001);
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  for (const id of [a, b])
    await run(
      `insert into orders(id,user_id,url,status,total_rub,px_quote) values('${id}','${user}','https://example.com','priced',40000,'{"version":"v","covered":true,"period":"${period}","spent":564,"x":564,"fees":0,"before":700,"usedBefore":0,"k":0,"goods":40000}')`,
    );
  const pay = (id) => run(`select px_pay('${user}','${id}',false,40000,'v')`);
  const results = await Promise.allSettled([pay(a), pay(b)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  await pay(a);
  const balance = () => val(`select remaining::int v from px_periods where id='${period}'`);
  assert.equal(await balance(), 136);
  const cancel = () => run(`select px_cancel('${a}',false,'${admin}',20)`);
  await cancel();
  await cancel();
  assert.equal(await balance(), 680);
  assert.equal(await val(`select balance::int v from users where id='${user}'`), 99001);
  await run(
    `update px_periods set ends_at=now()-interval '1 second';select px_subscribe('${user}','${crypto.randomUUID()}','PLUS',1)`,
  );
  await assert.rejects(pay(b));
  assert.equal(await val("select count(*)::int v from px_catalog where status='draft'"), 28);
  const black = crypto.randomUUID(),
    ship = crypto.randomUUID();
  await run(`update users set balance=10000 where id='${admin}';select px_subscribe('${admin}','${black}','BLACK',2);
insert into shipments(id,user_id,address_text) values('${ship}','${admin}','test');
select save_shipment_calc('${ship}','{"weight":2,"delivery":6000,"cost":5500,"insurance":0,"commission":0,"extras":-500,"quote":{"version":"test","period":"${black}","before":1250,"usedBefore":0,"k":500,"spent":500,"fees":0,"x":0}}','[{"kind":"discount","name":"BLACK","amount":-500}]','${admin}')`);
  const shipPay = () => run(`select px_pay('${admin}','${ship}',true,5500,'test')`);
  await assert.rejects(run(`select px_pay('${admin}','${ship}',true,5000,'test')`));
  await shipPay();
  await shipPay();
  assert.equal(await val(`select used::int v from px_periods where id='${black}'`), 500);
  await run(`select px_cancel('${ship}',true,'${admin}',0)`);
  assert.equal(await val(`select remaining::int v from px_periods where id='${black}'`), 1250);
  const legacy = await val("select id v from orders where url='https://example.org'");
  await run(`update orders set status='priced' where id='${legacy}'`);
  const owner = await val(`select user_id v from orders where id='${legacy}'`);
  await assert.rejects(run(`select px_pay('${owner}','${legacy}',false,120,'')`));
  assert.equal(await val(`select status v from orders where id='${legacy}'`), 'priced');
  await run(
    `update users set balance=1000 where id='${owner}';select px_pay('${owner}','${legacy}',false,120,'');update orders set status='at_warehouse',px_quote='{"goods":100}' where id='${legacy}';select award_order('${legacy}','${admin}')`,
  );
  assert.equal(await val(`select spent_rub::int v from users where id='${owner}'`), 100);
  // Имитируем базу с подписками до установки кэшбэка.
  await run("alter table px_plans drop column cashback_pct; update px_plans set low=10000 where code in ('LITE','PLUS'); update px_periods set plan=plan-'cashback_pct' where ends_at>now()");
  const auditCount = await val('select count(*) v from px_audit');
  await run(migration);
  assert.equal(await val('select count(*) v from px_audit'), auditCount);
  assert.equal(await liteLow(), 3000);
  assert.equal(await val("select low::int v from px_plans where code='PLUS'"),5000);
  assert.equal(await val(`select (plan->>'cashback_pct')::numeric::int v from px_periods where id='${black}'`), 5);
  for (const [plan, pct] of [['',0], ['LITE',1], ['PLUS',3], ['BLACK',5]]) {
    const who = crypto.randomUUID(), id = crypto.randomUUID(), sub = crypto.randomUUID();
    await run(`insert into users(id,role,balance,spent_rub) values('${who}','client',100000,1200000);
      insert into orders(id,user_id,url,status,total_rub) values('${id}','${who}','https://example.com','priced',1100)`);
    if (plan) await run(`select px_subscribe('${who}','${sub}','${plan}',version) from px_plans where code='${plan}'`);
    if (plan) await run(`update orders set px_quote=jsonb_build_object('period','${sub}'::text,'goods',1000.50,
      'covered',true,'before',(select remaining from px_periods where id='${sub}'),
      'usedBefore',0,'spent',0,'k',0,'fees',0,'x',0) where id='${id}'`);
    await run(`select px_pay('${who}','${id}',false,1100,'');
      update px_periods set ends_at=now() where user_id='${who}';
      update orders set status='at_warehouse',px_quote='{"goods":1000.50}' where id='${id}';
      select award_order('${id}','${admin}'); select award_order('${id}','${admin}')`);
    assert.equal(await val(`select cashback_pct::int v from orders where id='${id}'`),pct);
    assert.equal(await val(`select coalesce(sum(amount)*100,0)::int v from transactions where ref_id='${id}' and kind='cashback'`), Math.round(100050*pct/100));
  }
  console.log('Cashback 0/1/3/5%, expiry, rounding, goods only and duplicate awards OK');
  await assert.rejects(run(rollback),/PX_ACTIVITY/);
  await run('rollback');
  console.log('Safe rollback and guard OK');
  console.log('Shipping, price check, permissions, legacy, insufficient funds and loyalty OK');
  console.log('Migration, overlap, stale prices, restart and cancellation OK');
} catch (e) {
  console.error(e.message, e.where, e.position, e.query?.slice(e.position - 80, Number(e.position) + 80));
  process.exitCode = 1;
} finally {
  await db.close();
}
