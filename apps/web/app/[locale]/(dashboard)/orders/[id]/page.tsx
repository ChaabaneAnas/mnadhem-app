import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';
import { codedError } from '@/lib/api';
import { Link } from '@/i18n/navigation';
import { loadOrder } from '../_components/load-order';
import { OrderDetails } from '../_components/order-details';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, t] = await Promise.all([params, getTranslations('orderDetails')]);
  const order = await loadOrder(id);
  return { title: 'error' in order ? t('notFound') : t('title', { reference: order.reference }) };
}

/** An order opened by its link (shared, bookmarked or refreshed): its details as a page. */
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, t] = await Promise.all([params, getTranslations('orderDetails')]);
  const order = await loadOrder(id);
  const missing = 'error' in order;
  // Anything but a stale link: the dashboard's error boundary translates the code and offers a retry.
  if (missing && order.error !== 'ORDER_NOT_FOUND') throw codedError(order.error);
  return (
    <div className="mx-auto max-w-2xl p-4 sm:p-6 lg:p-8">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft size={14} aria-hidden className="rtl:rotate-180" />
        {t('back')}
      </Link>
      {missing ? (
        <>
          <h1 className="mt-3 text-xl font-semibold text-foreground">{t('notFound')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('notFoundHint')}</p>
        </>
      ) : (
        <>
          <h1 className="mt-3 mb-5 font-mono text-xl font-semibold text-foreground">
            {t('title', { reference: order.reference })}
          </h1>
          <OrderDetails order={order} now={Date.now()} />
        </>
      )}
    </div>
  );
}
