import type { Prisma } from '@mnadhem/database';

export type AdminActionKind =
  | 'PAYMENT_CONFIRMED'
  | 'PAYMENT_REJECTED'
  | 'CASH_RECORDED'
  | 'DAYS_EXTENDED'
  | 'PLAN_CHANGED'
  | 'CUSTOM_PRICE_SET'
  | 'NOTE_SAVED'
  | 'PRICE_LIST_SCHEDULED'
  | 'PRICE_LIST_CANCELLED';

/** Writes one audit entry, inside the caller's transaction so it lands with the change or not at all. */
export function audit(
  tx: Prisma.TransactionClient,
  entry: { actorId: string; action: AdminActionKind; workspaceId?: string; reason?: string | null; detail?: unknown },
) {
  return tx.adminAction.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      workspaceId: entry.workspaceId,
      reason: entry.reason || null,
      detail: entry.detail === undefined ? undefined : (JSON.parse(JSON.stringify(entry.detail)) as Prisma.InputJsonValue),
    },
  });
}
