const assert = require('node:assert/strict');
const ts = require('typescript'),
  fs = require('fs');
require.extensions['.ts'] = (m, p) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(p, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText,
    p,
  );
const { quote, margin, includedFor } = require('../src/lib/benefits.ts');
const { estimate, deliveryCost } = require('../src/lib/pricing.ts');
const { ruleFee, matchRules, round2 } = require('../src/lib/commission.ts');
assert.equal(includedFor(['PLUS'],'BLACK'),true);
assert.equal(includedFor(['PLUS'],'LITE'),false);
const lite = { code: 'LITE', low: 3000, high: 20000, price: 299, budget: 3000, reserve: 80, cap: 0 };
const plus = { ...lite, code: 'PLUS', low: 5000, high: 40000, price: 999, budget: 15000 };
const black = { ...plus, code: 'BLACK', low: 0, high: null, price: 2499, budget: 0, reserve: 650, cap: 1000 };
const t = { goods: 20000, commission: 700, insurance: 900, delivery: 975, handling: 164, covered: true, factor: 1.3, minMargin: 0 };
const plans = [lite, plus, black];
const qs = [undefined, ...plans].map((p) => quote(t, p));
assert.deepEqual(
  qs.map((x) => [x.fee, x.insurance, x.delivery, x.total, x.withPlan, x.saving]),
  [
    [700, 900, 975, 22575, 22575, 0],
    [350, 450, 975, 21775, 22074, 501],
    [0, 0, 975, 20975, 21974, 601],
    [0, 0, 877.5, 20877.5, 23376.5, -801.5],
  ],
);
assert.equal(qs.sort((a, b) => a.withPlan - b.withPlan)[0].code, 'PLUS');
assert.deepEqual(
  plans.map((p,i) => margin(p, 0, [140,700,1250][i], 0)),
  [27.1, 41.1, 159.1],
);
for (const [goods, expected] of [
  [2999.99, '001'],
  [3000, '101'],
  [4999.99, '101'],
  [5000, '111'],
  [9999.99, '111'],
  [10000, '111'],
  [20000, '111'],
  [20000.01, '011'],
  [40000, '011'],
  [40000.01, '001'],
]) {
  const results = plans.map((p) => quote({ ...t, goods }, p));
  assert.equal(results.map((q) => Number(q.eligible)).join(''), expected);
  for (const q of results) if (!q.eligible) assert.equal(q.spent, 0);
}
const big = { ...t, goods: 40000, insurance: 1800 };
const first = quote(big, plus);
assert.equal(first.remaining, 12500);
assert.equal(first.spent, 2500);
assert.equal(quote({...big,handling: 9000},plus).spent,2500);
const second = quote(big, plus, { ...first, plan: plus, remaining: 136 });
assert.deepEqual([second.spent, second.fees, second.remaining, second.charge], [136, 2364, 0, 0]);
const exhausted = quote(big, plus, {...second, plan:plus});
assert.deepEqual([exhausted.spent, exhausted.fees, exhausted.remaining], [0,2500,0]);
const partialLite = quote(t,lite,{plan:lite, remaining:100.01, used:0});
assert.deepEqual([partialLite.spent,partialLite.fees,partialLite.remaining],[100.01,1499.99,0]);
const air = { ...t, delivery: 6000 };
const flight = quote(air, black);
assert.deepEqual([flight.spent, flight.remaining, flight.k], [1600,null,600]);
const nextFlight = quote(air, black, { ...flight, plan: black });
assert.equal(nextFlight.k, 400);
const capped = quote(air, black, { ...nextFlight, plan: black });
assert.deepEqual([capped.k,capped.fees,capped.spent],[0,0,1600]);
assert.equal(quote({...t,goods:1000000,commission:25000},black).fees,0);
assert.ok(quote({ ...t, covered: false }).review.length);
assert.ok(quote({ ...t, handling: 2000, goods: 10000, insurance: 450 }, plus).review.length);
assert.equal(quote({ ...t, delivery: null }, black).delivery, null);
assert.equal(round2(1.005), 1.01);
assert.equal(round2(-1.005), -1.01);
assert.deepEqual(
  [650, 1600, 3000].map((per_kg) => deliveryCost({ per_kg, min_cost: 0 }, 1.5)),
  [975, 2400, 4500],
);
const rule = { fee_type: 'fixed', value: 700, active: true };
assert.equal(ruleFee(rule, 0, 10000, 2), 700);
assert.equal(ruleFee({ ...rule, unit: 'item' }, 0, 10000, 2), 1400);
assert.equal(ruleFee({ ...rule, fee_type: 'percent', value: 10, minimum: 990 }, 0, 5000), 990);
assert.equal(ruleFee({ ...rule, fee_type: 'per_kg' }, 1.5, 0), 1050);
assert.equal(matchRules([{ ...rule, active: false }], '').length, 0);
const cfg = { rate: 13.5, insurancePct: 4.5, tariffs: [], rules: [], fallbackFee: 700 };
const input = { qty: 2, priceCny: 100, weightKg: 0 };
assert.equal(estimate(input, cfg).goods, 2700);
assert.equal(estimate({ ...input, currency: 'RUB' }, cfg).goods, 200);
assert.equal(estimate({ ...input, priceCny: 200 }, cfg).goods, 5400);
for (const qty of [-1, 0, 1.5, Infinity]) assert.throws(() => estimate({ ...input, qty }, cfg));
for (const handling of [-1, NaN]) assert.throws(() => quote({ ...t, handling }));
console.log('Pricing examples, ranges, rounding, rules and review OK');
const { cartEstimate } = require('../src/lib/pricing.ts');
const cart = cartEstimate({ ...input, weightKg: 1.5, tariffId: 'car' }, [{ priceCny: 5000, qty: 1, currency: 'RUB', weight: 0 }], {
  ...cfg,
  tariffs: [{ id: 'car', per_kg: 650, min_cost: 0 }],
});
assert.deepEqual([cart.goods, cart.commission, cart.insurance, cart.delivery], [7700, 700, 346.5, 975]);
console.log('Mixed currency, single package and order fee OK');

// LITE thresholds apply to goods only, even when delivery raises the final price.
const sampleLite = quote({ ...t, goods: 6750, insurance: 303.75, delivery: 1300 }, lite);
assert.deepEqual([sampleLite.ordinary, sampleLite.total, sampleLite.saving], [9053.75, 8551.87, 202.88]);
const belowLite = quote({ ...t, goods: 2999, insurance: 134.96, delivery: 1300 }, lite);
assert.deepEqual([belowLite.eligible, belowLite.spent, belowLite.total], [false, 0, 5133.96]);
const firstLite = quote({ ...t, goods: 10000, insurance: 450, delivery: 1300 }, lite);
assert.deepEqual([firstLite.fee, firstLite.insurance, firstLite.ordinary - firstLite.total, firstLite.saving],
  [350, 225, 575, 276]);
console.log('LITE minimum and standalone monthly payment OK');

const categories = require('../src/lib/commission.ts').uniqueCategories([
  { category: ' обувь ' }, { category: 'Винил' }, { category: 'ДРУГОЕ' },
]);
assert.deepEqual(categories.slice(0, 3), ['Одежда', 'Обувь', 'Аксессуары']);
assert.deepEqual(categories.slice(-2), ['Винил', 'Другое']);
assert.equal(new Set(categories.map(x => x.toLowerCase())).size, categories.length);
assert.equal(matchRules([{category:''},{category:'обувь'}], 'Обувь')[0].category, 'обувь');
assert.equal(matchRules([{category:''}], 'Другое')[0].category, '');
assert.equal(matchRules([{category:''},{category:'Обувь'}], 'Кроссовки')[0].category, 'Обувь');
assert.equal(matchRules([{category:'Обувь'},{category:'Кроссовки'}], 'Кроссовки')[0].category, 'Кроссовки');
