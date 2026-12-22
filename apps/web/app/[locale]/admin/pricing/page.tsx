import { getTranslations } from 'next-intl/server';
import { adminRequest } from '@/lib/api';
import type { PriceListVersion } from '../_lib';
import { PricingEditor } from './pricing-editor';

export async function generateMetadata() {
  const t = await getTranslations('admin.nav');
  return { title: t('pricing') };
}

export default async function PricingPage() {
  const versions = await adminRequest<PriceListVersion[]>('/admin/pricing');
  return <PricingEditor versions={versions} />;
}
