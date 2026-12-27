import type { Position } from './pricing';
export function positions(fd: FormData): Position[] {
  return fd.getAll('item_url').map((url, i) => {
    const field = (k: string) =>
      String(fd.getAll('item_' + k)[i] ?? '')
        .trim()
        .slice(0, 2000);
    return {
      url: String(url).trim().slice(0, 2000),
      priceCny: Number(field('price')),
      qty: Number(field('qty')),
      category: field('category'),
      currency: field('currency') === 'RUB' ? 'RUB' : 'CNY',
      variant: field('variant'),
      weight: Number(field('weight')),
    };
  });
}
