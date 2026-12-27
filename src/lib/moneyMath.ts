// Round the decimal product only once, including currency conversion and fractions of kg.
export function product(...values: number[]) {
  let numerator = 1n,
    denominator = 1n;
  for (const n of values) {
    if (!Number.isFinite(n)) throw Error('Некорректная сумма');
    const [s, e = '0'] = String(n).split('e');
    const scale = (s.split('.')[1]?.length ?? 0) - Number(e);
    numerator *= BigInt(s.replace('.', '')) * 10n ** BigInt(Math.max(-scale, 0));
    denominator *= 10n ** BigInt(Math.max(scale, 0));
  }
  const cents = ((numerator < 0n ? -numerator : numerator) * 200n + denominator) / (2n * denominator);
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Сумма слишком велика');
  return Number(numerator < 0n ? -cents : cents) / 100;
}
export const amount = (n: number) => {
  if (!Number.isFinite(n) || n < 0 || n > 9999999999) throw Error('Недопустимая сумма');
  return n;
};
export const round2 = (n: number) => product(n);
