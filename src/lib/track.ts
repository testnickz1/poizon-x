import { randomInt } from 'crypto';

// Без похожих символов (0/O, 1/I): трек удобно диктовать и вводить вручную.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Внутренний трек-номер вида PX5002-K7M2QD. Менеджер может заменить его любым своим значением. */
export function generateTrack(prefix: string): string {
  let tail = '';
  for (let i = 0; i < 6; i++) tail += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${tail}`;
}
