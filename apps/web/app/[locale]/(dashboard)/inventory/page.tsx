import { getTranslations } from 'next-intl/server';
import { auth } from '@/auth';
import { apiRequest } from '@/lib/api';
import { InventoryClient } from './inventory-client';

interface Variant {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  stockPhysical: number;
  stockReserved: number;
  stockAvailable: number;
}

interface Product {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  variants: Variant[];
}

interface Tenant {
  id: string;
  storeType: 'MANUAL' | 'SHOPIFY' | 'WOOCOMMERCE';
}

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('inventory') };
}

export default async function InventoryPage() {
  const session = await auth();
  const activeTenantId = session?.user?.activeTenantId;

  const [products, tenants] = await Promise.all([
    apiRequest<Product[]>('/products'),
    apiRequest<Tenant[]>('/tenants/my'),
  ]);

  const storeType =
    tenants.find((t) => t.id === activeTenantId)?.storeType ?? 'MANUAL';

  return <InventoryClient products={products} storeType={storeType} />;
}
