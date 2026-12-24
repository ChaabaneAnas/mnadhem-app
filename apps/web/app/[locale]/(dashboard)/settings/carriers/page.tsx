import { getTranslations } from 'next-intl/server';
import { CarriersSection } from '../_components/carriers-section';
import { getCarrierCatalog, getCarriers, getPickup } from '../actions';
import { sectionTitle } from '../_components/section-title';

export const generateMetadata = sectionTitle('carriers');

/**
 * Loaded on the server, all at once. As a client page it waited for
 * hydration and then sent one server action each, which Next runs one after
 * another. A failure lands on the dashboard error boundary, which offers retry.
 */
export default async function CarriersPage() {
  const t = await getTranslations('settings');
  const [catalog, carriers, pickup] = await Promise.all([getCarrierCatalog(), getCarriers(), getPickup()]);

  return (
    <div className="max-w-5xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('tabs.carriers')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('carriersDesc')}</p>
      </div>
      <CarriersSection catalog={catalog} carriers={carriers} pickup={pickup} />
    </div>
  );
}
