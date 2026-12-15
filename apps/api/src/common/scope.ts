import { BadRequestException } from '@nestjs/common';
import type { StaffRole, WorkspaceKind } from '@mnadhem/database';

/**
 * What one request may touch, resolved by JwtGuard from the database on every
 * request (spec 7.1): the workspace, the caller's role in it, and its stores —
 * one store, or all of them when the session is on "All stores".
 */
export interface RequestScope {
  userId: string;
  workspaceId: string;
  kind: WorkspaceKind;
  role: StaffRole;
  /** Stores this request may read and act on. */
  storeIds: string[];
  /** The store new rows go to; null under "All stores", where the body must name one. */
  writeStoreId: string | null;
}

/** The store a create targets: the session's store, or the one named in the body. */
export function targetStore(scope: RequestScope, storeId?: string): string {
  const id = storeId ?? scope.writeStoreId;
  if (!id)
    throw new BadRequestException({ code: 'STORE_REQUIRED', message: 'Choose the store this belongs to.' });
  if (!scope.storeIds.includes(id))
    throw new BadRequestException({ code: 'STORE_NOT_IN_SCOPE', message: 'Store not found' });
  return id;
}
