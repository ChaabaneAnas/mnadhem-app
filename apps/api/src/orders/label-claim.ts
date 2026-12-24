/** Well past the slowest carrier call, so only a crash leaves a claim to expire. */
const CLAIM_MS = 5 * 60_000;

/** Claims made before this have expired. */
export const claimCutoff = () => new Date(Date.now() - CLAIM_MS);

/**
 * A carrier is being asked for this order's label right now. Whatever changes an
 * order must refuse meanwhile, under its lock: the parcel would not follow.
 */
export const labelInProgress = (order: { labelStartedAt: Date | null }): boolean =>
  order.labelStartedAt !== null && order.labelStartedAt > claimCutoff();
