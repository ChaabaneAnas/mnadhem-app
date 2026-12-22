import { getTranslations } from 'next-intl/server';
import { livePriceList, prisma, subscriptionState } from '@mnadhem/database';
import { Link } from '@/i18n/navigation';

const DAY = 86_400_000;

/**
 * Shown from a week before the subscription ends: a warning, then the grace
 * period, then read-only. The API applies the same rules to writes.
 */
export async function SubscriptionBanner({ workspaceId }: { workspaceId: string }) {
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { paidUntil: true } });
  if (!workspace) return null;
  const rules = await livePriceList(prisma);
  const state = subscriptionState(workspace.paidUntil, rules ?? undefined);
  if (state === 'ACTIVE') return null;

  const t = await getTranslations('billing.banner');
  const left = workspace.paidUntil.getTime() - Date.now();
  const message =
    state === 'ENDING'
      ? t('ending', { count: Math.ceil(left / DAY) })
      : state === 'GRACE'
        ? t('grace', { count: Math.max(1, Math.ceil((left + (rules?.graceDays ?? 7) * DAY) / DAY)) })
        : t('readOnly');
  const tone =
    state === 'READ_ONLY'
      ? 'border-danger-line bg-danger-soft text-danger'
      : state === 'GRACE'
        ? 'border-caution-line bg-caution-soft text-caution'
        : 'border-warning-line bg-warning-soft text-warning';

  return (
    <div role={state === 'READ_ONLY' ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm ${tone}`}>
      <span className="min-w-0 flex-1">{message}</span>
      <Link href="/settings/billing" className="font-medium underline underline-offset-2">
        {t('renew')}
      </Link>
    </div>
  );
}
