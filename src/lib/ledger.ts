import { db } from './db';

export type TxKind = 'topup' | 'order' | 'shipment' | 'cashback' | 'referral' | 'refund' | 'adjust' | 'bonus';

export class InsufficientFunds extends Error {
  constructor() {
    super('INSUFFICIENT_FUNDS');
  }
}

/** Любое изменение баланса — только через эту функцию (SQL apply_tx). */
export async function applyTx(
  userId: string,
  amount: number,
  kind: TxKind,
  note: string,
  refId?: string | null,
  by?: string | null,
): Promise<number> {
  const { data, error } = await db().rpc('apply_tx', {
    p_user: userId,
    p_amount: amount,
    p_kind: kind,
    p_note: note,
    p_ref: refId ?? null,
    p_by: by ?? null,
  });
  if (error) {
    if (error.message.includes('INSUFFICIENT_FUNDS')) throw new InsufficientFunds();
    throw new Error(error.message);
  }
  return Number(data);
}
