import { getTranslations } from 'next-intl/server';
import { getStores } from '../actions';
import { StoresSection } from '../_components/stores-section';
import { sectionTitle } from '../_components/section-title';

export const generateMetadata = sectionTitle('stores');

export default async function StoresPage() {
  const [stores, t] = await Promise.all([getStores(), getTranslations('settings.stores')]);
  return (
    <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>
      <StoresSection stores={stores} />
    </div>
  );
}
